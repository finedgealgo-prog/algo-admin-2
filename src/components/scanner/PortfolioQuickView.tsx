// PortfolioQuickView.tsx
// ──────────────────────
// A quick look at one portfolio from the list page: headline figures and current holdings in a
// popup, refreshed with live prices. The full page has the tabs and the trading actions.
import { authFetch } from "../../utils/authGuard";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Coins, Layers, Loader2, PiggyBank, TrendingDown, TrendingUp, Wallet, X } from "lucide-react";
import { KpiCard } from "./BacktestResultsOverview";

type Holding = {
  symbol?: string;
  position_status?: number | string;
  position_qty?: number | string;
  qty?: number | string;
  entry_price?: number | string;
  ltp?: number | string;
  overall_pnl_amount?: number | string;
  overall_pnl_percent?: number | string;
};

type Detail = { current_investment?: number; current_value?: number; idle_cash?: number; investments?: Holding[] };

type Props = {
  title: string;
  /** live detail endpoint of this portfolio */
  url: string;
  returns: number;
  returnPct: number;
  onOpenFull: () => void;
  onClose: () => void;
};

const REFRESH_MS = 5000;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const inr = (v: unknown) => {
  const n = num(v);
  return `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const toneText = (n: number) => (n > 0 ? "text-green-600 dark:text-green-400" : n < 0 ? "text-red-500 dark:text-red-400" : "text-heading");

export default function PortfolioQuickView({ title, url, returns, returnPct, onOpenFull, onClose }: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const response = await authFetch(url);
        const json = await response.json();
        if (!response.ok) throw new Error(json?.detail || "Unable to load portfolio.");
        if (active) {
          setDetail(json);
          setError("");
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load portfolio.");
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [url]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const holdings = (detail?.investments ?? []).filter((h) => num(h.position_status ?? 1) === 1);

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-[rgba(1,19,22,0.5)] p-3 backdrop-blur-[2px] sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Quick view: ${title}`}
        className="flex max-h-full w-full max-w-[900px] flex-col overflow-hidden rounded-2xl border border-border bg-card text-heading shadow-[0_30px_70px_-30px_rgba(1,19,22,0.6)]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-primary/10 via-transparent to-transparent px-5 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-heading text-base font-bold text-heading">{title}</h3>
            <p className="text-xs text-muted">Quick view · live prices</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 transition hover:bg-primary hover:text-white">
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto p-5 [scrollbar-width:thin]">
          {!detail ? (
            <div className="flex flex-col items-center gap-3 py-14 text-sm text-muted">
              {error ? <span className="text-red-500">{error}</span> : <><Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" /> Loading…</>}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard k={{ label: "Investment", icon: PiggyBank, value: inr(detail.current_investment) }} />
                <KpiCard k={{ label: "Current Value", icon: Wallet, value: inr(detail.current_value) }} />
                <KpiCard k={{ label: "Returns", icon: returns < 0 ? TrendingDown : TrendingUp, value: inr(returns), tone: returns > 0 ? "up" : returns < 0 ? "down" : "flat", sub: `${returnPct.toFixed(2)}%` }} />
                <KpiCard k={{ label: "Idle Cash", icon: Coins, value: inr(detail.idle_cash) }} />
              </div>

              <div className="mb-2 mt-5 flex items-center gap-2 text-[13px] font-bold text-heading">
                <Layers className="size-4 text-primary" aria-hidden="true" /> Active Holdings ({holdings.length})
              </div>
              <div className="overflow-x-auto [scrollbar-width:thin]">
                <table className="w-full min-w-[560px] border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      {["Symbol", "Qty", "Entry", "LTP", "P&L"].map((label, i) => (
                        <th key={label} className={`bg-primary px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-white first:rounded-l-lg last:rounded-r-lg ${i ? "text-right" : "text-left"}`}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {holdings.map((h, i) => {
                      const pnl = num(h.overall_pnl_amount);
                      const cell = "border-b border-border/60 px-3 py-2";
                      return (
                        <tr key={`${h.symbol}-${i}`} className={i % 2 ? "bg-surface" : ""}>
                          <td className={`${cell} font-semibold`}>{h.symbol}</td>
                          <td className={`${cell} text-right`}>{num(h.position_qty ?? h.qty)}</td>
                          <td className={`${cell} text-right`}>{inr(h.entry_price)}</td>
                          <td className={`${cell} text-right`}>{inr(h.ltp)}</td>
                          <td className={`${cell} text-right font-semibold ${toneText(pnl)}`}>{inr(pnl)} <span className="text-[11.5px]">({num(h.overall_pnl_percent).toFixed(2)}%)</span></td>
                        </tr>
                      );
                    })}
                    {!holdings.length ? (
                      <tr><td colSpan={5} className="py-8 text-center text-muted">No active holdings.</td></tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <footer className="flex justify-end border-t border-border px-5 py-3">
          <button type="button" onClick={onOpenFull} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white transition hover:brightness-110">
            Open full page <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
