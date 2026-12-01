import { useEffect, useRef, useState } from "react";
import { authFetch } from "../../utils/authGuard";

// Sub-admin's "user" filter on AlgoTest Positions: pick one of your investors to see the page
// as they see it — i.e. narrowed to the AlgoTest broker linked to them. It only drives the
// page's existing broker filter (onSelect(brokerId | null)); nothing else changes.
const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");

interface Investor { id: string; name: string; mobile: string; algotest_broker_id: string; is_active: boolean }

// brokerName returns null for a broker with no strategies on the page right now — such an
// investor can't be picked: the page's broker filter would match no broker card and its
// Broker Settings / Overall Square Off fall back to "all brokers".
export default function InvestorFilter({ brokerFilter, brokerName, onSelect }: {
  brokerFilter: string | null;
  brokerName: (id: string) => string | null;
  onSelect: (brokerId: string | null) => void;
}) {
  const [investors, setInvestors] = useState<Investor[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    authFetch(`${ALGO2}/algo/investors`).then(async (res) => {
      if (res.ok) setInvestors((await res.json()).investors ?? []);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // the sidebar / Live-Forward switch can change the broker filter too — drop the user
  // selection once it no longer matches what's shown
  const current = investors.find((i) => i.id === selected && i.algotest_broker_id && i.algotest_broker_id === brokerFilter) ?? null;

  const pick = (inv: Investor | null) => {
    setSelected(inv?.id ?? null);
    onSelect(inv ? inv.algotest_broker_id : null);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`flex h-9 items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${current ? "border-primary bg-primary text-white" : "border-border bg-card text-heading hover:border-primary hover:text-primary"}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
        {current ? current.name : "All users"}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="topmenu-card desktop-submenu-pop absolute left-0 top-full z-30 mt-2 max-h-[360px] w-[280px] overflow-y-auto p-1.5">
          <button type="button" onClick={() => pick(null)}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-surface-alt ${!current ? "bg-primary/10 font-semibold text-primary" : "text-heading"}`}>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-alt text-[12px] font-bold text-primary">★</span>
            All users <span className="ml-auto text-[11px] font-normal text-muted">every broker</span>
          </button>
          {investors.length === 0 && <p className="px-3 py-2 text-[12px] text-muted">No investors yet — add them on the Investors page.</p>}
          {investors.map((inv) => {
            const linked = !!inv.algotest_broker_id;
            const name = linked ? brokerName(inv.algotest_broker_id) : null;
            const usable = !!name;
            return (
              <button key={inv.id} type="button" disabled={!usable} onClick={() => pick(inv)}
                title={!linked ? "No AlgoTest account linked — set it on the Investors page" : usable ? "" : "Their AlgoTest account has no strategies here right now"}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors enabled:hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50 ${current?.id === inv.id ? "bg-primary/10 font-semibold text-primary" : "text-heading"}`}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[12px] font-bold uppercase text-primary">{inv.name.charAt(0)}</span>
                <span className="min-w-0">
                  <span className="block truncate">{inv.name}</span>
                  <span className="block truncate text-[11px] font-normal text-muted">{!linked ? "Not linked" : usable ? name : "No strategies right now"}{inv.is_active ? "" : " · disabled"}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
