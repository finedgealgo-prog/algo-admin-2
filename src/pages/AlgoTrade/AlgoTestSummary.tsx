import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { MtmGraphModal, type MtmExecution } from "./MtmGraph";
import { ZERO_TAX, calcBtBrokerage, calcBtTaxes, type BtChargeTrade } from "../../utils/tradeCharges";

// Under AlgoTest Positions' Broker Settings card: LiveTrade's charges row as four tiles
// (brokerage, taxes, margin, net debit/credit), plus the Strategy ↔ Positions view switch and
// the Positions View table. Charges use LiveTrade's formulas (utils/tradeCharges.ts); the
// AlgoTest legs are mapped onto them below.

interface Leg {
  id: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  entry_price: number | null;
  entry_time?: string;
  exit_price: number | null;
  ltp: number | null;
  pnl: number;
  is_open: boolean;
}
interface Execution {
  id: string;
  name: string;
  ticker: string;
  broker_name: string;
  active_on_server: boolean;
  is_open: boolean;
  open_legs: number;
  pnl_multiplier: number;
  mtm: number;
  legs: Leg[];
}
export type ViewMode = "strategy" | "positions";

const fmtMoney = (n: number) => "₹ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPrice = (v: number | null) => (v == null || !isFinite(v) ? "-" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pnlColor = (v: number) => (v >= 0 ? "#16a34a" : "#ef4444");

// AlgoTest quantities are in units already, so each leg is `quantity` lots of size 1;
// only legs that have an entry count (LiveTrade: legs with an entry_trade).
function chargeTrades(list: Execution[]): BtChargeTrade[] {
  return list
    .map(ex => ({
      legs: ex.legs.filter(l => l.entry_price != null).map(l => ({
        lots: l.quantity || 1, lot_size: 1, position: l.side.toLowerCase(),
        entry_price: (l.entry_price ?? 0) * ex.pnl_multiplier, exit_price: (l.exit_price ?? 0) * ex.pnl_multiplier,
      })),
    }))
    .filter(t => t.legs.length > 0);
}

// LiveTrade's Net Debit/Credit: open legs only, a SELL brings premium in (+), a BUY pays it (−).
// Prices are scaled by the strategy's ₹ multiplier, same as its MTM.
function netDebitCredit(list: Execution[]): number {
  return list.reduce((total, ex) => ex.legs.filter(l => l.is_open && l.entry_price != null).reduce((s, l) => {
    const value = (l.entry_price ?? 0) * l.quantity * ex.pnl_multiplier;
    return l.side === "SELL" ? s + value : s - value;
  }, total), 0);
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-300 ${checked ? "bg-primary" : "bg-border"}`}>
      <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-300 ${checked ? "translate-x-[18px]" : "translate-x-[3px]"}`} />
    </button>
  );
}

function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);
  return ref;
}

function MetricTile({ icon, label, children, accent = "text-primary bg-primary/10" }: { icon: React.ReactNode; label: React.ReactNode; children: React.ReactNode; accent?: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card px-3.5 py-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_14px_30px_-20px_rgb(var(--nx-primary-rgb)/0.6)]">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${accent}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-body">{label}</div>
        <div className="mt-1">{children}</div>
      </div>
    </div>
  );
}

const Icon = {
  coins: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><ellipse cx="9" cy="7" rx="6" ry="3" /><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7" /><path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3" /></svg>,
  receipt: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  lock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>,
  swap: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M7 4L3 8l4 4" /><path d="M3 8h14" /><path d="M17 20l4-4-4-4" /><path d="M21 16H7" /></svg>,
  pencil: <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5"><path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L6.75 6.774a2.75 2.75 0 0 0-.718 1.272l-.351 1.406a.75.75 0 0 0 .913.913l1.406-.351a2.75 2.75 0 0 0 1.272-.718l4.261-4.263a1.75 1.75 0 0 0 0-2.475ZM3.75 12.5a.75.75 0 0 0 0 1.5h8.5a.75.75 0 0 0 0-1.5h-8.5Z" /></svg>,
  info: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3.5 w-3.5"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>,
};

export function AlgoTestSummaryBar({ executions }: { executions: Execution[] }) {
  // LiveTrade's defaults: both toggles off, ₹0 per order
  const [includeBrokerage, setIncludeBrokerage] = useState(false);
  const [includeTaxes, setIncludeTaxes] = useState(false);
  const [brokerageRate, setBrokerageRate] = useState(0);
  const [brokerageRateType, setBrokerageRateType] = useState<"per_order" | "per_lot">("per_order");
  const [editBrokerage, setEditBrokerage] = useState(false);
  const [taxInfo, setTaxInfo] = useState(false);
  const brokerageRef = useClickAway(editBrokerage, () => setEditBrokerage(false));

  const trades = useMemo(() => chargeTrades(executions), [executions]);
  const brokerageTotal = useMemo(() => (includeBrokerage ? calcBtBrokerage(trades, brokerageRate, brokerageRateType) : 0), [includeBrokerage, trades, brokerageRate, brokerageRateType]);
  const taxAgg = useMemo(() => (includeTaxes ? calcBtTaxes(trades) : ZERO_TAX), [includeTaxes, trades]);
  const netDC = useMemo(() => netDebitCredit(executions), [executions]);

  return (
    <div className="nx-fade-up mb-5 w-full rounded-2xl border border-border bg-card shadow-[0_20px_50px_-28px_rgba(31,41,55,0.35)]">
      {/* charges & capital, as tiles */}
      <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricTile icon={Icon.coins} label={<><span>Include Brokerage</span><Switch checked={includeBrokerage} onChange={setIncludeBrokerage} label="Include brokerage" /></>}>
          <div ref={brokerageRef} className="relative flex items-center gap-1.5">
            <span className={`font-heading text-[16px] font-bold tabular-nums ${includeBrokerage ? "text-heading" : "text-muted"}`}>{fmtMoney(brokerageTotal)}</span>
            {includeBrokerage && (
              <button type="button" title="Edit brokerage" onClick={() => setEditBrokerage(v => !v)} className="text-muted transition-colors hover:text-primary">{Icon.pencil}</button>
            )}
            {editBrokerage && (
              <div className="topmenu-card desktop-submenu-pop absolute left-0 top-full z-40 mt-2 w-max p-3">
                <p className="mb-2.5 text-xs font-semibold text-heading">Brokerage</p>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} value={brokerageRate} onChange={e => setBrokerageRate(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-20 rounded-lg border border-border bg-surface-alt/50 px-2.5 text-sm text-heading focus:border-primary focus:outline-none" />
                  <select value={brokerageRateType} onChange={e => setBrokerageRateType(e.target.value as "per_order" | "per_lot")}
                    className="h-9 rounded-lg border border-border bg-card px-2 text-sm text-heading focus:border-primary focus:outline-none">
                    <option value="per_order">per order</option>
                    <option value="per_lot">per lot</option>
                  </select>
                  <button type="button" onClick={() => setEditBrokerage(false)} className="nx-btn nx-btn-primary h-9 px-4 text-[13px]">Done</button>
                </div>
              </div>
            )}
          </div>
        </MetricTile>

        <MetricTile icon={Icon.receipt} accent="text-amber-600 bg-amber-500/10 dark:text-amber-400" label={<><span>Taxes &amp; charges</span><Switch checked={includeTaxes} onChange={setIncludeTaxes} label="Include taxes and charges" /></>}>
          <div className="relative flex items-center gap-1.5" onMouseEnter={() => setTaxInfo(true)} onMouseLeave={() => setTaxInfo(false)}>
            <span className={`font-heading text-[16px] font-bold tabular-nums ${includeTaxes ? "text-heading" : "text-muted"}`}>{fmtMoney(taxAgg.total)}</span>
            {includeTaxes && <span className="text-muted">{Icon.info}</span>}
            {taxInfo && includeTaxes && (
              <div className="topmenu-card desktop-submenu-pop absolute left-0 top-full z-40 mt-2 w-60 p-3">
                <p className="mb-2 text-xs font-semibold text-heading">Taxes &amp; charges</p>
                <div className="space-y-1.5 text-xs text-body">
                  {[["STT", taxAgg.stt], ["Exchange transaction charges", taxAgg.exchange], ["Stamp charges", taxAgg.stamp], ["SEBI turnover fees", taxAgg.sebi], ["GST", taxAgg.gst]].map(([k, v]) => (
                    <div key={k as string} className="flex items-center justify-between gap-2"><span>{k}</span><span className="font-medium tabular-nums text-heading">{fmtMoney(v as number)}</span></div>
                  ))}
                  <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5 font-semibold text-heading"><span>Total</span><span className="tabular-nums">{fmtMoney(taxAgg.total)}</span></div>
                </div>
              </div>
            )}
          </div>
        </MetricTile>

        <MetricTile icon={Icon.lock} accent="text-body bg-surface-alt" label={<span>Margin Blocked <span className="font-normal text-muted">(approx)</span></span>}>
          {/* LiveTrade has no margin source either and shows ₹ 0 */}
          <span className="font-heading text-[16px] font-bold tabular-nums text-heading">₹ 0</span>
        </MetricTile>

        <MetricTile icon={Icon.swap} accent={netDC >= 0 ? "text-emerald-600 bg-emerald-500/10 dark:text-emerald-400" : "text-red-500 bg-red-500/10"}
          label={<span className="inline-flex items-center gap-1" title="Premium received (sell) minus paid (buy) on open legs">Net Debit/Credit <span className="text-muted">{Icon.info}</span></span>}>
          <span className="font-heading text-[16px] font-bold tabular-nums" style={{ color: pnlColor(netDC) }}>{fmtMoney(netDC)}</span>
          <span className="ml-1.5 text-[11px] font-medium text-muted">{netDC >= 0 ? "credit" : "debit"}</span>
        </MetricTile>
      </div>

    </div>
  );
}

// Strategy View (portfolio tree) ↔ Positions View (every leg in one table): sliding teal pill
export function ViewSwitch({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  return (
    <div className="relative grid grid-cols-2 rounded-full border border-border bg-surface-alt p-1">
      <span aria-hidden className="absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-full bg-primary shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.7)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateX(${value === "positions" ? 100 : 0}%)` }} />
      {(["strategy", "positions"] as ViewMode[]).map(v => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={`relative z-10 h-8 min-w-[124px] rounded-full px-4 font-heading text-[12.5px] font-semibold transition-colors duration-300 ${value === v ? "text-white" : "text-body hover:text-primary"}`}>
          {v === "strategy" ? "Strategy View" : "Positions View"}
        </button>
      ))}
    </div>
  );
}

// ── Positions View: every leg of every visible strategy in one table ──
export function AlgoTestPositionsView({ executions }: { executions: Execution[] }) {
  const rows = executions.flatMap(ex => ex.legs.map(leg => ({ ex, leg })));
  const [openOnly, setOpenOnly] = useState(false);
  const shown = openOnly ? rows.filter(r => r.leg.is_open) : rows;
  return (
    <div className="nx-fade-up overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <span className="font-heading text-[15px] font-bold text-heading">All positions <span className="ml-1 rounded-full bg-surface-alt px-2 py-0.5 text-[11px] text-body">{shown.length}</span></span>
        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-body">
          Open only <Switch checked={openOnly} onChange={setOpenOnly} label="Open positions only" />
        </label>
      </div>
      <div className="overflow-x-auto dark:[color-scheme:dark]">
        <table className="w-full min-w-[860px] text-[13px]">
          <thead>
            <tr className="bg-surface-alt text-left text-[11px] font-semibold uppercase tracking-wide text-body">
              <th className="px-4 py-2.5">Instrument</th>
              <th className="px-3 py-2.5">Strategy</th>
              <th className="px-3 py-2.5">Side</th>
              <th className="px-3 py-2.5 text-right">Qty</th>
              <th className="px-3 py-2.5 text-right">Entry</th>
              <th className="px-3 py-2.5 text-right">LTP</th>
              <th className="px-3 py-2.5 text-right">Exit</th>
              <th className="px-4 py-2.5 text-right">P&amp;L</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-muted">No positions.</td></tr>
            )}
            {shown.map(({ ex, leg }) => (
              <tr key={`${ex.id}:${leg.id}`} className={`transition-colors hover:bg-surface-alt/50 ${leg.is_open ? "text-heading" : "text-muted"}`}>
                <td className="px-4 py-2.5 font-semibold">
                  <span className="inline-flex items-center gap-2">
                    <i className={`h-2 w-2 rounded-full ${leg.is_open ? "bg-emerald-500" : "bg-border"}`} />{leg.symbol}
                  </span>
                </td>
                <td className="max-w-[220px] truncate px-3 py-2.5 text-body" title={ex.name}>{ex.name}<span className="ml-1.5 text-[11px] text-muted">{ex.broker_name}</span></td>
                <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${leg.side === "SELL" ? "bg-red-500/10 text-red-500" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"}`}>{leg.side}</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{leg.quantity}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmtPrice(leg.entry_price)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{leg.is_open ? fmtPrice(leg.ltp) : "-"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmtPrice(leg.exit_price)}</td>
                <td className="px-4 py-2.5 text-right font-bold tabular-nums" style={{ color: pnlColor(leg.pnl) }}>{fmtMoney(leg.pnl)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Total MTM tools (LiveTrade / FastForward2's MTM / Analysis / Replay icons) ──
// MTM opens the Group MTM Graph (MtmGraph.tsx: FastForward2's /algo/mtm/historical-data graph).
// Analysis / Replay open the Analyse and Bar-Replay pages by our portfolio id — AlgoTest
// strategies have none and those pages aren't in this app yet, so they stay disabled.
const toolBtn = "flex h-8 w-8 items-center justify-center rounded-lg text-body transition-colors hover:bg-surface-alt hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-body";

export function MtmTools({ totalMtm, records, title }: { totalMtm: number; records: MtmExecution[]; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" title="MTM" onClick={() => setOpen(true)} className={toolBtn}>
        <svg viewBox="0 0 16 16" fill="currentColor" className="h-[17px] w-[17px]"><path fillRule="evenodd" d="M0 0h1v15h15v1H0zm10 3.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V4.9l-3.613 4.417a.5.5 0 0 1-.74.037L7.06 6.767l-3.656 5.027a.5.5 0 0 1-.808-.588l4-5.5a.5.5 0 0 1 .758-.06l2.609 2.61L13.445 4H10.5a.5.5 0 0 1-.5-.5" /></svg>
      </button>
      <button type="button" disabled title="Analysis — available once the Analyse page is moved to this app" className={toolBtn}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]"><path d="M1.3 1.3v11.4c0 1.1.9 2 2 2h11.4" /><path d="M3.3 11.3l3.1-3.6c.5-.6 1.4-.6 1.9 0l.6.7c.5.6 1.4.6 1.9 0l3.1-3.6" /><path d="M3.3 14l3.1-3.6c.5-.6 1.4-.6 1.9 0l.6.7c.5.6 1.4.6 1.9 0l3.1-3.6" /></svg>
      </button>
      <button type="button" disabled title="Replay — available once the Bar Replay page is moved to this app" className={toolBtn}>
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-[17px] w-[17px]"><path d="M12 20.75a7.25 7.25 0 0 1-7.25-7.25.75.75 0 0 1 1.5 0A5.75 5.75 0 1 0 12 7.75H9.5a.75.75 0 0 1 0-1.5H12a7.25 7.25 0 0 1 0 14.5Z" /><path d="M12 10.75a.75.75 0 0 1-.53-.22l-3-3a.75.75 0 0 1 1.06-1.06L12 9.94l2.47-2.47a.75.75 0 1 1 1.06 1.06l-3 3a.75.75 0 0 1-.53.22Z" /></svg>
      </button>
      <MtmGraphModal open={open} onClose={() => setOpen(false)} records={records} currentMtm={totalMtm} title={title} />
    </div>
  );
}
