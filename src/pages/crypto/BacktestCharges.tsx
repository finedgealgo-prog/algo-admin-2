// BacktestCharges.tsx
// "Taxes & charges" widget for the Crypto → Strategy Backtest page (AlgoTest style):
// a toggle that deducts charges from every trade, the total underneath, and a breakdown
// popover. Delta Exchange is a crypto exchange, so the Indian equity levies (Clearing,
// IPFT, STT, Stamp Duty, SEBI, Exchange) are always 0; only Trading Fee + 18% GST apply.
// The fee model (rate on notional, capped at a % of premium) is editable in the popover.
import { useEffect, useRef, useState } from "react";

export type ChargeTotals = { notional: number; tradingFee: number; gst: number };
export type FeeModel = { ratePct: number; capPct: number; gstPct: number };

type Props = {
  enabled: boolean;
  onToggle: (on: boolean) => void;
  totals: ChargeTotals;
  model: FeeModel;
  onModelChange: (m: FeeModel) => void;
  money: (v: number) => string;
};

export default function BacktestCharges({ enabled, onToggle, totals, model, onModelChange, money }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const total = totals.tradingFee + totals.gst;
  const lines: [string, number][] = [
    ["Clearing Charges", 0],
    ["IPFT", 0],
    ["STT", 0],
    ["Stamp Duty", 0],
    ["SEBI Charges", 0],
    ["Exchange Charges", 0],
  ];
  const numField = (key: keyof FeeModel, label: string, step: number) => (
    <label className="flex items-center justify-between gap-2 text-[12px] text-muted">
      {label}
      <span className="flex items-center gap-1">
        <input
          type="number"
          min={0}
          step={step}
          value={model[key]}
          onChange={(e) => onModelChange({ ...model, [key]: Math.max(0, Number(e.target.value) || 0) })}
          className="w-[72px] rounded-lg border border-border bg-card px-2 py-1 text-right text-[12px] text-heading focus:border-primary focus:outline-none"
        />
        %
      </span>
    </label>
  );

  return (
    <div ref={ref} className="relative flex flex-col items-end">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-heading">
        Taxes &amp; charges
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => onToggle(!enabled)}
          className={`relative h-5 w-9 rounded-full transition-colors ${enabled ? "bg-primary" : "bg-border"}`}
          title={enabled ? "Charges are deducted from PnL" : "Charges are not deducted"}
        >
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${enabled ? "left-[18px]" : "left-0.5"}`} />
        </button>
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`mt-1 inline-flex items-center gap-1.5 font-heading text-[18px] font-bold tabular-nums transition ${
          enabled ? "text-heading" : "text-muted line-through decoration-1"
        } hover:text-primary`}
      >
        {money(total)}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="topmenu-card desktop-submenu-pop absolute right-0 top-full z-50 mt-2 w-[300px] p-4 text-[13px]">
          <div className="mb-3 font-heading text-[15px] font-bold text-heading">Breakdown</div>
          <div className="space-y-2">
            {lines.map(([k, v]) => (
              <div key={k} className="flex justify-between text-body">
                <span className="text-muted">{k}</span>
                <span className="tabular-nums">{money(v)}</span>
              </div>
            ))}
            <div className="flex justify-between">
              <span className="text-muted">Notional Value</span>
              <span className="tabular-nums text-heading">{money(totals.notional)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Trading Fee</span>
              <span className="tabular-nums text-heading">{money(totals.tradingFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">GST ({model.gstPct}%)</span>
              <span className="tabular-nums text-heading">{money(totals.gst)}</span>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
            <span className="font-semibold text-heading">Total</span>
            <span className="font-heading text-[17px] font-bold tabular-nums text-heading">{money(total)}</span>
          </div>

          <div className="mt-4 space-y-2 rounded-xl bg-surface-alt/60 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted">Fee model (per fill)</div>
            {numField("ratePct", "Fee on notional", 0.001)}
            {numField("capPct", "Capped at premium", 0.1)}
            {numField("gstPct", "GST", 1)}
            <div className="text-[11px] leading-snug text-muted">
              Fee = min(rate × spot × qty, cap × premium × qty), charged on entry and exit of every leg.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
