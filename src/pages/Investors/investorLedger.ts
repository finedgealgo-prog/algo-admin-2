// investorLedger.ts
// ─────────────────
// Investor History (InvestorHistory.tsx): types, API and the profit-sharing maths.
//
// Profit sharing uses a high-water mark with loss carry-forward. Cumulative profit is the running
// sum of the monthly profits, and its peak is the highest it has been. The owner's share is taken
// only on the part of cumulative profit above the previous peak:
//   Aug +2000 → cum 2000, peak 0 → shared 2000 → owner 35% = 700, client 1300, peak 2000
//   Sep −1000 → cum 1000           → shared 0   (loss month, nothing shared), carry forward 1000
//   Oct +1500 → cum 2500, peak 2000 → shared 500 → owner 175, client 1325, peak 2500
//   Nov     0 → cum 2500 = peak     → shared 0
// Value = everything invested (by that month end) + cumulative profit, e.g. 30000 → 32000 → 31000 → 32500.
import { createContext } from "react";
import { authFetch } from "../../utils/authGuard";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
export const LEDGER_API = `${ALGO2}/algo/investor-ledger`;

/** how the history trees render: the sub-admin's editable view, or an investor login's read-only
 * "My Investment" view (which reads proofs through /me/files) */
export const LedgerView = createContext<{ readOnly: boolean; fileUrl: (investorId: string, fileId: string) => string }>({
  readOnly: false,
  fileUrl: (investorId, fileId) => `${LEDGER_API}/${investorId}/files/${fileId}`,
});

export type EntryKind = "investment" | "payout" | "profit" | "return" | "bonus";
export interface Entry {
  id: string;
  kind: EntryKind;
  date: string;
  month: string;
  amount: number;
  note: string;
  // kind "return" (annual income plan): the period it pays and how
  period?: string;
  period_start?: string;
  percent?: number;
  method?: string;
  ref?: string;
  file_id?: string;
  file_name?: string;
  file_type?: string;
  referral_id?: string; // kind "bonus": the investor this referral bonus is for
}
export type Plan = "profit_sharing" | "annual_income";
export const TERMS = [3, 6, 12] as const;
export const METHODS = ["GPay", "PhonePe", "Paytm", "UPI", "Net banking", "Cash", "Cheque", "Other"] as const;
export const termLabel = (t: number) => (t === 12 ? "1 year" : `${t} months`);
export interface Investor {
  id: string;
  first_name: string;
  last_name: string;
  annual_income: number | null;
  plan: Plan;
  annual_rate: number | null; // annual income: % a year
  return_term: number; // annual income: paid every 3 / 6 / 12 months
  referred_by: string; // investor who brought this one in ("" = none)
  referral_percent: number | null; // that referrer's one-time bonus, % of this investment
  login_id: string; // investor login that sees this record in My Investment ("" = none)
  client_share: number;
  owner_share: number;
  investment_date: string;
  investment_amount: number;
  note: string;
  entries: Entry[];
}

export interface Deposit { id: string | null; date: string; amount: number; note: string }
export interface MonthRow {
  month: string; // YYYY-MM
  entryId: string;
  profit: number;
  invested: number; // invested by this month end
  cumProfit: number;
  prevPeak: number;
  peak: number;
  shared: number; // profit above the previous peak: what the split applies to
  recovered: number; // part of this month's profit that only won back an earlier loss
  owner: number;
  client: number;
  value: number;
  carry: number; // loss still to win back before sharing again
  payouts: Entry[];
  paid: number;
  pending: number;
}
export interface Ledger {
  deposits: Deposit[];
  months: MonthRow[];
  invested: number;
  cumProfit: number;
  value: number;
  peak: number;
  carry: number;
  ownerTotal: number;
  clientTotal: number;
  paidTotal: number;
  pending: number;
  unassignedPayouts: Entry[];
  returns: ReturnPeriod[]; // annual income plan
  returnsPaid: number;
  returnsDue: number; // due date passed, not paid yet
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}

/** The investor's whole history worked out; `extra` previews a profit not saved yet (it replaces that month). */
export function computeLedger(inv: Investor, extra?: { month: string; amount: number }): Ledger {
  const deposits: Deposit[] = [
    { id: null, date: inv.investment_date, amount: inv.investment_amount, note: "Initial investment" },
    ...inv.entries.filter((e) => e.kind === "investment").map((e) => ({ id: e.id, date: e.date, amount: e.amount, note: e.note })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  let profits = inv.entries.filter((e) => e.kind === "profit");
  if (extra) profits = [...profits.filter((e) => e.month !== extra.month), { id: "", kind: "profit", date: monthEnd(extra.month), month: extra.month, amount: extra.amount, note: "" }];
  profits.sort((a, b) => a.month.localeCompare(b.month));

  const payouts = inv.entries.filter((e) => e.kind === "payout");
  const months = new Set(profits.map((p) => p.month));

  let cum = 0;
  let peak = 0;
  const rows: MonthRow[] = profits.map((p) => {
    const end = monthEnd(p.month);
    const invested = deposits.filter((d) => d.date <= end).reduce((s, d) => s + d.amount, 0);
    const prevPeak = peak;
    cum = r2(cum + p.amount);
    const shared = r2(Math.max(0, cum - prevPeak));
    peak = Math.max(prevPeak, cum);
    const owner = r2((shared * inv.owner_share) / 100);
    const mine = payouts.filter((x) => x.month === p.month);
    const paid = r2(mine.reduce((s, x) => s + x.amount, 0));
    return {
      month: p.month,
      entryId: p.id,
      profit: p.amount,
      invested,
      cumProfit: cum,
      prevPeak,
      peak,
      shared,
      recovered: p.amount > 0 ? r2(p.amount - shared) : 0,
      owner,
      client: r2(p.amount - owner),
      value: r2(invested + cum),
      carry: r2(peak - cum),
      payouts: mine,
      paid,
      pending: r2(owner - paid),
    };
  });

  const invested = deposits.reduce((s, d) => s + d.amount, 0);
  const ownerTotal = r2(rows.reduce((s, m) => s + m.owner, 0));
  const returns = inv.plan === "annual_income" ? returnSchedule(inv, deposits) : [];
  const paidTotal = r2(payouts.reduce((s, x) => s + x.amount, 0));
  return {
    deposits,
    months: rows,
    invested,
    cumProfit: cum,
    value: r2(invested + cum),
    peak,
    carry: r2(peak - cum),
    ownerTotal,
    clientTotal: r2(rows.reduce((s, m) => s + m.client, 0)),
    paidTotal,
    pending: r2(ownerTotal - paidTotal),
    unassignedPayouts: payouts.filter((x) => !x.month || !months.has(x.month)),
    returns,
    returnsPaid: r2(inv.entries.filter((e) => e.kind === "return").reduce((s, e) => s + e.amount, 0)),
    returnsDue: r2(returns.filter((p) => p.status === "due").reduce((s, p) => s + p.amount, 0)),
  };
}

/* ───────── annual income: return schedule ───────── */

export interface ReturnPeriod {
  no: number;
  start: string; // YYYY-MM-DD
  due: string; // period end = when the return is due
  principal: number; // invested by the period start
  percent: number; // rate × term / 12
  amount: number;
  paid?: Entry;
  status: "paid" | "due" | "upcoming";
}

function addMonths(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const first = new Date(y, m - 1 + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)).toLocaleDateString("en-CA");
}

/** Periods from the investment date, every return_term months: at least the first year, then on until
 * the next one still to come (and any period already paid). A period's return = invested by its start ×
 * annual % × term / 12. */
export function returnSchedule(inv: Investor, deposits: Deposit[]): ReturnPeriod[] {
  const term = inv.return_term || 3;
  const rate = inv.annual_rate || 0;
  if (!rate || !inv.investment_date) return [];
  const paid = new Map(inv.entries.filter((e) => e.kind === "return" && e.period).map((e) => [e.period!, e]));
  const lastPaid = [...paid.keys()].sort().pop() ?? "";
  const now = today();
  const minPeriods = Math.ceil(12 / term);
  const out: ReturnPeriod[] = [];
  for (let i = 0; i < 400; i++) {
    const start = addMonths(inv.investment_date, i * term);
    const due = addMonths(inv.investment_date, (i + 1) * term);
    if (i >= minPeriods && start > now && due > lastPaid) break;
    const principal = deposits.filter((d) => d.date <= start).reduce((s, d) => s + d.amount, 0);
    const percent = Math.round(((rate * term) / 12) * 10000) / 10000;
    const p = paid.get(due);
    out.push({ no: i + 1, start, due, principal, percent, amount: r2((principal * percent) / 100), paid: p, status: p ? "paid" : due <= now ? "due" : "upcoming" });
  }
  return out;
}

/* ───────── referral bonus ───────── */

export interface Bonus {
  referred: Investor;
  percent: number;
  amount: number;
  firstPayment: string; // when the bonus is paid (see bonusDate)
  reason: string; // which payout it goes with
  paid?: Entry;
  status: "paid" | "due" | "upcoming";
}

/** the new investor's first return: annual income → one return term after investing;
 * profit sharing → the month end of the month they invested */
export function firstPaymentDate(inv: Pick<Investor, "plan" | "return_term" | "investment_date">) {
  if (!inv.investment_date) return "";
  return inv.plan === "annual_income" ? addMonths(inv.investment_date, inv.return_term || 3) : monthEnd(inv.investment_date.slice(0, 7));
}

/** when the referrer gets the bonus:
 *  new investor on annual income            → with the new investor's first return (whatever the referrer's plan)
 *  new on profit sharing, referrer annual   → with the referrer's next return due on/after the new investor joined
 *  both profit sharing                      → with the referrer's payout at the end of the month the new investor joined */
export function bonusDate(referred: Pick<Investor, "plan" | "return_term" | "investment_date">, referrer: Investor): { date: string; reason: string } {
  if (!referred.investment_date) return { date: "", reason: "" };
  if (referred.plan === "annual_income")
    return { date: firstPaymentDate(referred), reason: `first return of the new investor (after ${termLabel(referred.return_term || 3)})` };
  if (referrer.plan === "annual_income" && referrer.investment_date) {
    const term = referrer.return_term || 3;
    for (let i = 1; i < 1000; i++) {
      const due = addMonths(referrer.investment_date, i * term);
      if (due >= referred.investment_date) return { date: due, reason: `${referrer.first_name}'s next return (Return ${i})` };
    }
  }
  return { date: monthEnd(referred.investment_date.slice(0, 7)), reason: `${referrer.first_name}'s month-end payout` };
}

/** the bonuses an investor earns for the investors they referred */
export function referralBonuses(referrer: Investor, all: Investor[]): Bonus[] {
  const now = today();
  return all
    .filter((i) => i.referred_by === referrer.id && i.id !== referrer.id)
    .map((referred) => {
      const percent = referred.referral_percent ?? 0;
      const { date: firstPayment, reason } = bonusDate(referred, referrer);
      const paid = referrer.entries.find((e) => e.kind === "bonus" && e.referral_id === referred.id);
      return { referred, percent, amount: r2((referred.investment_amount * percent) / 100), firstPayment, reason, paid, status: paid ? "paid" : firstPayment <= now ? "due" : "upcoming" } as Bonus;
    })
    .sort((a, b) => a.firstPayment.localeCompare(b.firstPayment));
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(`${LEDGER_API}${path}`, init?.body ? { ...init, headers: { "Content-Type": "application/json" } } : init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (body as { detail?: unknown }).detail;
    throw new Error(typeof d === "string" ? d : `HTTP ${res.status}`);
  }
  return body as T;
}

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const money = (n: number) => `₹${inr.format(Math.abs(n))}`;
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(n)}`;
export const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
};
export const dateLabel = (d: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const today = () => new Date().toLocaleDateString("en-CA");
