// InvestorHistory.tsx
// ───────────────────
// Investors → Investor History: the sub-admin's own book of investors. The list shows each investor's
// basic details; "Update history" adds an investment, a pay-in (the client paying the owner's share) or a month's
// profit. Expanding a row shows the full history as a tree: investments, then year → month, each month
// with its profit split (high-water mark, loss carried forward) and the pay-ins against it.
// (Entries of kind "payout" are profit-sharing pay-ins: money in from the client. Money out to the
// client — annual income returns, referral bonuses — is kind "return" / "bonus".)
// Annual income plan: a fixed % a year paid every 3 / 6 / 12 months; the tree lists each return period,
// and its edit icon records the payment (%, date, method, reference number or uploaded proof).
// Maths: investorLedger.ts. Backend: algo-2_0 api/routers/investor_ledger.py.
import { Fragment, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate } from "react-router";
import { Link2, ArrowDownCircle, ArrowUpCircle, CalendarDays, CheckCircle2, Gift, Search, UserPlus, X, ChevronRight, Clock, FileText, Paperclip, Pencil, PiggyBank, Receipt, Trash2, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import { useAuth } from "../../context/AuthContext";
import { authFetch } from "../../utils/authGuard";
import { api, bonusDate, LedgerView, computeLedger, firstPaymentDate, referralBonuses, type Bonus, dateLabel, METHODS, money, monthLabel, signed, termLabel, TERMS, today, type Entry, type EntryKind, type Investor, type Ledger, type MonthRow, type Plan, type ReturnPeriod } from "./investorLedger";
import DateInput from "../../components/ui/DateInput";

const inputCls = "mt-1.5 block h-11 w-full rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15";
const labelCls = "text-[12px] font-semibold text-heading";
const tone = (n: number) => (n > 0 ? "text-emerald-600 dark:text-emerald-400" : n < 0 ? "text-red-500" : "text-muted");

interface Form { id?: string; login_id: string; is_referral: boolean; referred_by: string; referral_percent: string; first_name: string; last_name: string; plan: Plan; annual_rate: string; return_term: number; client_share: string; investment_date: string; investment_amount: string; note: string }
const EMPTY: Form = { login_id: "", is_referral: false, referred_by: "", referral_percent: "", first_name: "", last_name: "", plan: "annual_income", annual_rate: "", return_term: 3, client_share: "65", investment_date: today(), investment_amount: "", note: "" };
const closeCls = "-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white";
const pct = (n: number) => `${Math.round(n * 10000) / 10000}%`;

export function PlanChip({ inv }: { inv: Investor }) {
  return inv.plan === "annual_income" ? (
    <span className="flex flex-wrap gap-1">
      <Chip cls="bg-sky-500/10 text-sky-600 dark:text-sky-400">Annual income {inv.annual_rate}%</Chip>
      <Chip>every {termLabel(inv.return_term)}</Chip>
    </span>
  ) : (
    <span className="flex flex-wrap gap-1">
      <Chip cls="bg-emerald-500/10 text-emerald-600">{inv.client_share}% client</Chip>
      <Chip cls="bg-violet-500/10 text-violet-600 dark:text-violet-400">{inv.owner_share}% owner</Chip>
    </span>
  );
}

/* ───────────── tree ───────────── */

export function Tree({ children }: { children: ReactNode }) {
  return <ul className="relative">{children}</ul>;
}

/** one node: an elbow joins it to its parent's line; the line runs on past it unless it is the last child */
export function Node({ last, label, children, open, onToggle }: { last: boolean; label: ReactNode; children?: ReactNode; open?: boolean; onToggle?: () => void }) {
  return (
    <li className="relative pl-7">
      {!last && <span aria-hidden className="absolute bottom-0 left-2.5 top-0 border-l-2 border-border" />}
      <span aria-hidden className="absolute left-2.5 top-0 h-[22px] w-4 rounded-bl-lg border-b-2 border-l-2 border-border" />
      <div className="flex items-start gap-1.5 py-1">
        {onToggle && (
          <button type="button" onClick={onToggle} className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-alt hover:text-heading" aria-label={open ? "Collapse" : "Expand"}>
            <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        )}
        <div className="min-w-0 flex-1">{label}</div>
      </div>
      {children && (!onToggle || open) && <div className="pb-1">{children}</div>}
    </li>
  );
}

export function Chip({ children, cls = "bg-surface-alt text-body" }: { children: ReactNode; cls?: string }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>;
}

function DeleteBtn({ onClick, title }: { onClick: () => void; title: string }) {
  if (useContext(LedgerView).readOnly) return null;
  return (
    <button type="button" title={title} onClick={onClick} className="rounded-md p-1 text-muted opacity-0 transition hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100">
      <Trash2 size={13} />
    </button>
  );
}

function MonthLine({ m, inv }: { m: MonthRow; inv: Investor }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-1 text-[12.5px]">
      <span className={`flex items-center gap-1 font-bold ${tone(m.profit)}`}>
        {m.profit < 0 ? <TrendingDown size={14} /> : <TrendingUp size={14} />}
        {signed(m.profit)}
      </span>
      {m.profit < 0 ? (
        <Chip cls="bg-red-500/10 text-red-500">Loss month · no sharing</Chip>
      ) : m.shared === 0 ? (
        <Chip>{m.profit === 0 ? "No profit · no sharing" : `Recovering loss · no sharing`}</Chip>
      ) : (
        <>
          {m.recovered > 0 && <Chip cls="bg-amber-500/10 text-amber-600">{money(m.recovered)} loss recovered</Chip>}
          <Chip cls="bg-primary/10 text-primary">Shared on {money(m.shared)}</Chip>
          <Chip cls="bg-emerald-500/10 text-emerald-600">Client {inv.client_share}% {money(m.shared - m.owner)}</Chip>
          <Chip cls="bg-violet-500/10 text-violet-600 dark:text-violet-400">Owner {inv.owner_share}% {money(m.owner)}</Chip>
        </>
      )}
      <span className="text-muted">·</span>
      <span className="text-body">Value <b className="text-heading">{money(m.value)}</b></span>
      <span className="text-body">Peak <b className="text-heading">{money(m.invested + m.peak)}</b></span>
      {m.carry > 0 && <Chip cls="bg-red-500/10 text-red-500">Carry forward {money(m.carry)}</Chip>}
      {m.owner > 0 && (m.pending <= 0 ? <Chip cls="bg-emerald-500/10 text-emerald-600">Paid ✓</Chip> : <Chip cls="bg-amber-500/10 text-amber-600">Pending {money(m.pending)}</Chip>)}
    </div>
  );
}

function PeriodLine({ p, onEdit }: { p: ReturnPeriod; onEdit: () => void }) {
  const { readOnly } = useContext(LedgerView);
  const st = {
    paid: <Chip cls="bg-emerald-500/10 text-emerald-600"><CheckCircle2 size={11} className="mr-0.5 inline" />Payment done</Chip>,
    due: <Chip cls="bg-amber-500/10 text-amber-600"><Clock size={11} className="mr-0.5 inline" />Due · not paid</Chip>,
    upcoming: <Chip>Upcoming</Chip>,
  }[p.status];
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <span className="w-20 font-bold text-heading">Return {p.no}</span>
      <span className="text-body">{dateLabel(p.start)} → {dateLabel(p.due)}</span>
      <span className="text-muted">·</span>
      <span className="text-body">{pct(p.percent)} of {money(p.principal)} =</span>
      <b className="text-heading">{money(p.paid ? p.paid.amount : p.amount)}</b>
      {st}
      {!readOnly && (
        <button type="button" onClick={onEdit} title={p.paid ? "Edit payment" : "Mark as paid"}
          className="flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11.5px] font-semibold text-primary transition hover:border-primary hover:bg-primary/10">
          <Pencil size={11} />{p.paid ? "Edit" : "Update"}
        </button>
      )}
    </div>
  );
}

function PaidLine({ e, onProof, onDelete }: { e: Entry; onProof: () => void; onDelete: () => void }) {
  return (
    <span className="group flex flex-wrap items-center gap-2 text-[12.5px]">
      <CheckCircle2 size={14} className="text-emerald-500" />
      <span className="text-body">Paid {dateLabel(e.date)}</span>
      <b className="text-heading">{money(e.amount)}</b>
      <Chip cls="bg-primary/10 text-primary">{pct(e.percent ?? 0)}</Chip>
      <Chip>{e.method}</Chip>
      {e.ref && <span className="text-body">Ref <b className="font-mono text-heading">{e.ref}</b></span>}
      {e.file_id && (
        <button type="button" onClick={onProof} className="flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 text-[11.5px] font-semibold text-sky-600 hover:bg-sky-500/20 dark:text-sky-400">
          <Paperclip size={11} />{e.file_name || "Payment proof"}
        </button>
      )}
      {e.note && <span className="text-muted">{e.note}</span>}
      <DeleteBtn title="Delete this payment (back to not paid)" onClick={onDelete} />
    </span>
  );
}

/** an uploaded proof, fetched with the login token and shown as an image or pdf */
export function ProofView({ invId, entry }: { invId: string; entry: Entry }) {
  const { fileUrl } = useContext(LedgerView);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let made = "";
    authFetch(fileUrl(invId, entry.file_id ?? ""))
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        made = URL.createObjectURL(await r.blob());
        setUrl(made);
      })
      .catch((e) => setError((e as Error).message));
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [invId, entry.file_id, fileUrl]);
  if (error) return <p className="text-[13px] text-red-500">Could not load the document: {error}</p>;
  if (!url) return <p className="text-[13px] text-muted">Loading document…</p>;
  return entry.file_type === "application/pdf"
    ? <iframe src={url} title={entry.file_name} className="h-[65vh] w-full rounded-xl border border-border" />
    : <img src={url} alt={entry.file_name} className="mx-auto max-h-[65vh] rounded-xl border border-border object-contain" />;
}

export function HistoryTree({ inv, ledger, bonuses, onDelete, onReturn, onProof, onBonus }: { inv: Investor; ledger: Ledger; bonuses: Bonus[]; onDelete: (id: string, what: string) => void; onReturn: (p: ReturnPeriod) => void; onProof: (e: Entry) => void; onBonus: (b: Bonus) => void }) {
  const { readOnly } = useContext(LedgerView);
  const years = useMemo(() => {
    const by = new Map<string, MonthRow[]>();
    for (const m of ledger.months) by.set(m.month.slice(0, 4), [...(by.get(m.month.slice(0, 4)) ?? []), m]);
    return [...by.entries()];
  }, [ledger.months]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const toggle = (k: string) => setClosed((c) => ({ ...c, [k]: !c[k] }));
  const annual = inv.plan === "annual_income";
  const returnYears = useMemo(() => {
    const by = new Map<string, ReturnPeriod[]>();
    for (const p of ledger.returns) by.set(p.due.slice(0, 4), [...(by.get(p.due.slice(0, 4)) ?? []), p]);
    return [...by.entries()];
  }, [ledger.returns]);
  const branches = 1 + (annual ? 1 : years.length) + (ledger.unassignedPayouts.length ? 1 : 0) + (bonuses.length ? 1 : 0);
  let n = 0;
  const isLast = () => ++n === branches;

  return (
    <div className="rounded-xl border border-border bg-surface-alt/30 px-4 py-3">
      <div className="mb-1 flex items-center gap-2 text-[13px] font-bold text-heading">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] text-white">{inv.first_name.charAt(0).toUpperCase()}</span>
        {inv.first_name} {inv.last_name}
        <span className="font-normal text-muted">· history</span>
      </div>
      <Tree>
        <Node
          last={isLast()}
          open={!closed.inv}
          onToggle={() => toggle("inv")}
          label={
            <span className="flex flex-wrap items-center gap-2 text-[13px]">
              <PiggyBank size={15} className="text-primary" />
              <b className="text-heading">Investments</b>
              <Chip cls="bg-primary/10 text-primary">{ledger.deposits.length}</Chip>
              <span className="text-body">Total <b className="text-heading">{money(ledger.invested)}</b></span>
            </span>
          }
        >
          <Tree>
            {ledger.deposits.map((d, i) => (
              <Node
                key={d.id ?? "initial"}
                last={i === ledger.deposits.length - 1}
                label={
                  <span className="group flex items-center gap-2 text-[12.5px]">
                    <ArrowDownCircle size={14} className="text-emerald-500" />
                    <span className="w-24 text-body">{dateLabel(d.date)}</span>
                    <b className="text-heading">{money(d.amount)}</b>
                    {d.note && <span className="text-muted">{d.note}</span>}
                    {d.id && <DeleteBtn title="Delete this investment" onClick={() => onDelete(d.id!, `investment of ${money(d.amount)} on ${dateLabel(d.date)}`)} />}
                  </span>
                }
              />
            ))}
          </Tree>
        </Node>

        {annual && (
          <Node
            last={isLast()}
            open={!closed.returns}
            onToggle={() => toggle("returns")}
            label={
              <span className="flex flex-wrap items-center gap-2 text-[13px]">
                <Receipt size={15} className="text-sky-500" />
                <b className="text-heading">Returns</b>
                <Chip cls="bg-sky-500/10 text-sky-600 dark:text-sky-400">{inv.annual_rate}% a year · every {termLabel(inv.return_term)}</Chip>
                <span className="text-body">Paid <b className="text-emerald-600 dark:text-emerald-400">{money(ledger.returnsPaid)}</b></span>
                {ledger.returnsDue > 0 && <span className="text-body">Due <b className="text-amber-600">{money(ledger.returnsDue)}</b></span>}
              </span>
            }
          >
            <Tree>
              {returnYears.map(([year, periods], yi) => (
                <Node
                  key={year}
                  last={yi === returnYears.length - 1}
                  open={!closed[`r${year}`]}
                  onToggle={() => toggle(`r${year}`)}
                  label={
                    <span className="flex items-center gap-2 text-[13px]">
                      <CalendarDays size={14} className="text-primary" />
                      <b className="text-heading">{year}</b>
                      <span className="text-muted">{periods.length} return{periods.length === 1 ? "" : "s"} due this year</span>
                    </span>
                  }
                >
                  <Tree>
                    {periods.map((p, i) => (
                      <Node
                        key={p.due}
                        last={i === periods.length - 1}
                        open={!closed[p.due]}
                        onToggle={p.paid ? () => toggle(p.due) : undefined}
                        label={<PeriodLine p={p} onEdit={() => onReturn(p)} />}
                      >
                        {p.paid && (
                          <Tree>
                            <Node last label={<PaidLine e={p.paid} onProof={() => onProof(p.paid!)} onDelete={() => onDelete(p.paid!.id, `return payment of period ${p.no}`)} />} />
                          </Tree>
                        )}
                      </Node>
                    ))}
                  </Tree>
                </Node>
              ))}
            </Tree>
          </Node>
        )}

        {!annual && years.map(([year, rows]) => (
          <Node
            key={year}
            last={isLast()}
            open={!closed[year]}
            onToggle={() => toggle(year)}
            label={
              <span className="flex flex-wrap items-center gap-2 text-[13px]">
                <CalendarDays size={15} className="text-primary" />
                <b className="text-heading">{year}</b>
                <span className={`font-semibold ${tone(rows.reduce((s, m) => s + m.profit, 0))}`}>{signed(rows.reduce((s, m) => s + m.profit, 0))}</span>
                <span className="text-body">Owner share <b className="text-heading">{money(rows.reduce((s, m) => s + m.owner, 0))}</b></span>
              </span>
            }
          >
            <Tree>
              {rows.map((m, i) => (
                <Node
                  key={m.month}
                  last={i === rows.length - 1}
                  open={!closed[m.month]}
                  onToggle={m.payouts.length ? () => toggle(m.month) : undefined}
                  label={
                    <div className="group flex flex-wrap items-center gap-2">
                      <span className="w-20 text-[13px] font-bold text-heading">{monthLabel(m.month)}</span>
                      <MonthLine m={m} inv={inv} />
                      <DeleteBtn title="Delete this month's profit" onClick={() => onDelete(m.entryId, `profit of ${monthLabel(m.month)}`)} />
                    </div>
                  }
                >
                  {m.payouts.length > 0 && (
                    <Tree>
                      {m.payouts.map((p, j) => (
                        <Node
                          key={p.id}
                          last={j === m.payouts.length - 1}
                          label={
                            <span className="group flex items-center gap-2 text-[12.5px]">
                              <ArrowUpCircle size={14} className="text-violet-500" />
                              <span className="text-body">Pay-in received {dateLabel(p.date)}</span>
                              <b className="text-heading">{money(p.amount)}</b>
                              {p.method && <Chip>{p.method}</Chip>}
                              {p.ref && <span className="text-body">Ref <b className="font-mono text-heading">{p.ref}</b></span>}
                              {p.file_id && (
                                <button type="button" onClick={() => onProof(p)} className="flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 text-[11.5px] font-semibold text-sky-600 hover:bg-sky-500/20 dark:text-sky-400">
                                  <Paperclip size={11} />{p.file_name || "Payment proof"}
                                </button>
                              )}
                              {p.note && <span className="text-muted">{p.note}</span>}
                              <DeleteBtn title="Delete this pay-in" onClick={() => onDelete(p.id, `pay-in of ${money(p.amount)} on ${dateLabel(p.date)}`)} />
                            </span>
                          }
                        />
                      ))}
                    </Tree>
                  )}
                </Node>
              ))}
            </Tree>
          </Node>
        ))}

        {bonuses.length > 0 && (
          <Node
            last={isLast()}
            open={!closed.bonus}
            onToggle={() => toggle("bonus")}
            label={
              <span className="flex flex-wrap items-center gap-2 text-[13px]">
                <Gift size={15} className="text-primary" />
                <b className="text-heading">Referral bonus</b>
                <Chip cls="bg-primary/10 text-primary">{bonuses.length}</Chip>
                <span className="text-muted">details in the Referral bonus tab</span>
              </span>
            }
          >
            <Tree>
              {bonuses.map((b, i) => (
                <Node
                  key={b.referred.id}
                  last={i === bonuses.length - 1}
                  label={
                    <span className="flex flex-wrap items-center gap-2 text-[12.5px]">
                      <span className="w-20 font-bold text-heading">{b.firstPayment ? monthLabel(b.firstPayment.slice(0, 7)) : "—"}</span>
                      <span className="text-body">{dateLabel(b.firstPayment)} · for referring <b className="text-heading">{b.referred.first_name} {b.referred.last_name}</b></span>
                      <b className="text-primary">{money(b.paid?.amount ?? b.amount)}</b>
                      {STATUS_CHIP[b.status]}
                      {!readOnly && (
                        <button type="button" onClick={() => onBonus(b)} className="flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11.5px] font-semibold text-primary hover:border-primary hover:bg-primary/10">
                          <Pencil size={11} />{b.paid ? "Edit" : "Update"}
                        </button>
                      )}
                    </span>
                  }
                />
              ))}
            </Tree>
          </Node>
        )}

        {ledger.unassignedPayouts.length > 0 && (
          <Node
            last={isLast()}
            label={<span className="flex items-center gap-2 text-[13px]"><Wallet size={15} className="text-violet-500" /><b className="text-heading">Pay-ins without a profit month</b></span>}
          >
            <Tree>
              {ledger.unassignedPayouts.map((p, j) => (
                <Node
                  key={p.id}
                  last={j === ledger.unassignedPayouts.length - 1}
                  label={
                    <span className="group flex items-center gap-2 text-[12.5px]">
                      <span className="text-body">{dateLabel(p.date)} {p.month && `(for ${monthLabel(p.month)})`}</span>
                      <b className="text-heading">{money(p.amount)}</b>
                      <DeleteBtn title="Delete this pay-in" onClick={() => onDelete(p.id, `pay-in of ${money(p.amount)}`)} />
                    </span>
                  }
                />
              ))}
            </Tree>
          </Node>
        )}
      </Tree>
      {!annual && !ledger.months.length && <p className="mt-2 pl-7 text-[12px] text-muted">No monthly profit added yet{readOnly ? "." : " — use Update history → Profit."}</p>}
    </div>
  );
}

/* ───────────── update history popup ───────────── */

function UpdateHistory({ inv, onClose, onSaved }: { inv: Investor; onClose: () => void; onSaved: () => void }) {
  const ledger = useMemo(() => computeLedger(inv), [inv]);
  const [kind, setKind] = useState<EntryKind>("investment");
  const [amount, setAmount] = useState("");
  // pay-in: how the client paid
  const [method, setMethod] = useState("");
  const [proof, setProof] = useState<"ref" | "file">("ref");
  const [ref, setRef] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [date, setDate] = useState(today());
  const lastMonth = ledger.months[ledger.months.length - 1]?.month;
  const nextMonth = (() => {
    if (!lastMonth) return today().slice(0, 7);
    const [y, m] = lastMonth.split("-").map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  })();
  const [month, setMonth] = useState(nextMonth);
  const dueMonths = ledger.months.filter((m) => m.owner > 0);
  const [payMonth, setPayMonth] = useState(dueMonths.find((m) => m.pending > 0)?.month ?? dueMonths[dueMonths.length - 1]?.month ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const payRow = ledger.months.find((m) => m.month === payMonth);
  const switchKind = (k: EntryKind) => {
    setKind(k);
    setError("");
    setAmount(k === "payout" && payRow && payRow.pending > 0 ? String(payRow.pending) : "");
  };
  const pickPayMonth = (m: string) => {
    setPayMonth(m);
    const row = ledger.months.find((x) => x.month === m);
    setAmount(row && row.pending > 0 ? String(row.pending) : "");
  };

  const amt = Number(amount);
  const preview = kind === "profit" && amount.trim() !== "" && Number.isFinite(amt) && month ? computeLedger(inv, { month, amount: amt }).months.find((m) => m.month === month) : undefined;
  const replacing = kind === "profit" && ledger.months.some((m) => m.month === month);
  const valid = Number.isFinite(amt) && amount.trim() !== "" && (kind === "profit" ? !!month : amt > 0 && !!date
    && (kind !== "payout" || (!!payMonth && !!method && (proof === "ref" ? !!ref.trim() : !!file))));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const proofFile = kind === "payout" && proof === "file" && file ? { name: file.name, type: file.type, data: await readFile(file) } : null;
      const body = kind === "profit" ? { kind, month, amount: amt, note }
        : kind === "payout" ? { kind, date, amount: amt, note, month: payMonth, method, ref: proof === "ref" ? ref : "", file: proofFile }
        : { kind, date, amount: amt, note };
      await api(`/${inv.id}/entries`, { method: "POST", body: JSON.stringify(body) });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tabs: { k: EntryKind; label: string; icon: ReactNode }[] = [
    { k: "investment", label: "Investment", icon: <ArrowDownCircle size={15} /> },
    ...(inv.plan === "annual_income" ? [] : [
      { k: "payout" as const, label: "Pay-in", icon: <Wallet size={15} /> },
      { k: "profit" as const, label: "Profit", icon: <TrendingUp size={15} /> },
    ]),
  ];

  return (
    <div>
      <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
        <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Update history</div>
        <h2 className="font-heading text-[17px] font-bold text-heading">{inv.first_name} {inv.last_name}</h2>
        {inv.plan === "annual_income" && <p className="mt-1 text-[12px] text-muted">Annual income plan: record each return from its Update button in the history tree.</p>}
        <div className={`mt-3 grid gap-1 rounded-xl bg-surface-alt p-1 ${tabs.length === 3 ? "grid-cols-3" : "grid-cols-1"}`}>
          {tabs.map((t) => (
            <button key={t.k} type="button" onClick={() => switchKind(t.k)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-semibold transition ${kind === t.k ? "bg-card text-primary shadow-sm" : "text-body hover:text-heading"}`}>
              {t.icon}{t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 px-6 py-5">
        {kind === "investment" && (
          <>
            <div className="rounded-xl border border-border">
              <div className="flex justify-between border-b border-border px-3.5 py-2 text-[12px] font-bold uppercase tracking-wide text-body">
                <span>Invested so far</span><span className="text-heading">{money(ledger.invested)}</span>
              </div>
              <div className="max-h-36 overflow-y-auto">
                {ledger.deposits.map((d) => (
                  <div key={d.id ?? "initial"} className="flex justify-between px-3.5 py-1.5 text-[12.5px]">
                    <span className="text-body">{dateLabel(d.date)} {d.note && <span className="text-muted">· {d.note}</span>}</span>
                    <b className="text-heading">{money(d.amount)}</b>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={labelCls}>Amount
                <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="eg. 10000" autoFocus />
              </label>
              <label className={labelCls}>Date
                <DateInput className={inputCls} value={date} onChange={setDate} />
              </label>
            </div>
          </>
        )}

        {kind === "payout" && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[["Owner share earned", ledger.ownerTotal], ["Pay-in received", ledger.paidTotal], ["Pending", ledger.pending]].map(([l, v]) => (
                <div key={l as string} className="rounded-xl border border-border px-2 py-2">
                  <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{l}</div>
                  <div className={`text-[15px] font-bold ${l === "Pending" && (v as number) > 0 ? "text-amber-600" : "text-heading"}`}>{money(v as number)}</div>
                </div>
              ))}
            </div>
            {dueMonths.length === 0 ? (
              <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-[13px] text-amber-600">No owner share yet — add a month's profit first (Profit tab).</p>
            ) : (
              <>
                <label className={labelCls}>For month <span className="font-normal text-muted">(client pays the owner's {inv.owner_share}% of that month's profit)</span>
                  <select className={inputCls} value={payMonth} onChange={(e) => pickPayMonth(e.target.value)}>
                    {dueMonths.map((m) => (
                      <option key={m.month} value={m.month}>
                        {monthLabel(m.month)} · share {money(m.owner)} · {m.pending > 0 ? `pending ${money(m.pending)}` : "paid"}
                      </option>
                    ))}
                  </select>
                </label>
                {payRow && (
                  <p className="-mt-2 text-[12px] text-muted">
                    {monthLabel(payRow.month)}: profit {signed(payRow.profit)}, shared on {money(payRow.shared)} → {inv.owner_share}% = <b className="text-heading">{money(payRow.owner)}</b>, received {money(payRow.paid)}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <label className={labelCls}>Pay-in amount
                    <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </label>
                  <label className={labelCls}>Received on
                    <DateInput className={inputCls} value={date} onChange={setDate} />
                  </label>
                </div>
                <label className={labelCls}>Paid through
                  <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">Choose…</option>
                    {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                {method && (
                  <>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-alt p-1">
                      {([["ref", "Reference number"], ["file", "Upload payment proof"]] as const).map(([k, l]) => (
                        <button key={k} type="button" onClick={() => setProof(k)}
                          className={`rounded-lg py-2 text-[13px] font-semibold transition ${proof === k ? "bg-card text-primary shadow-sm" : "text-body hover:text-heading"}`}>{l}</button>
                      ))}
                    </div>
                    {proof === "ref" ? (
                      <label className={labelCls}>Reference number
                        <input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / transaction id" />
                      </label>
                    ) : (
                      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-5 text-center transition hover:border-primary hover:bg-primary/5">
                        <Paperclip size={18} className="text-primary" />
                        <span className="text-[13px] font-semibold text-heading">{file ? file.name : "Choose a screenshot or pdf"}</span>
                        <span className="text-[11.5px] text-muted">png / jpg / webp / pdf · up to 5 MB</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0] ?? null; setError(f && f.size > 5 * 1024 * 1024 ? "File must be under 5 MB" : ""); setFile(f && f.size <= 5 * 1024 * 1024 ? f : null); }} />
                      </label>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}

        {kind === "profit" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className={labelCls}>Month
                <DateInput className={inputCls} mode="month" value={month} onChange={setMonth} />
              </label>
              <label className={labelCls}>Month-end profit <span className="font-normal text-muted">(− for loss)</span>
                <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="eg. 2000 or -1000" autoFocus />
              </label>
            </div>
            {replacing && <p className="-mt-2 text-[12px] text-amber-600">{monthLabel(month)} already has a profit — saving replaces it.</p>}
            {preview && (
              <div className="rounded-xl border border-border bg-surface-alt/40 p-3.5 text-[12.5px]">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{monthLabel(month)} · preview</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                  <span className="text-body">Peak before</span><b className="text-right text-heading">{money(preview.invested + preview.prevPeak)}</b>
                  <span className="text-body">Value after this month</span><b className="text-right text-heading">{money(preview.value)}</b>
                  <span className="text-body">Profit above peak (shared)</span><b className="text-right text-primary">{money(preview.shared)}</b>
                  <span className="text-body">Client gets</span><b className={`text-right ${tone(preview.client)}`}>{signed(preview.client)}</b>
                  <span className="text-body">Client pays owner ({inv.owner_share}%)</span><b className="text-right text-violet-600 dark:text-violet-400">{money(preview.owner)}</b>
                  {preview.carry > 0 && (<><span className="text-body">Loss carried forward</span><b className="text-right text-red-500">{money(preview.carry)}</b></>)}
                </div>
                <p className="mt-2 text-[11.5px] text-muted">
                  {preview.profit < 0
                    ? "Loss month: nothing is shared; the loss must be won back before sharing starts again."
                    : preview.shared === 0
                      ? "Still at or below the peak: no profit sharing this month."
                      : preview.recovered > 0
                        ? `${money(preview.recovered)} only won back the earlier loss; sharing is on the ${money(preview.shared)} above the peak.`
                        : `New peak: the whole profit is shared ${inv.client_share}/${inv.owner_share}.`}
                </p>
              </div>
            )}
          </>
        )}

        {(kind !== "payout" || dueMonths.length > 0) && (
          <label className={labelCls}>Note <span className="font-normal text-muted">(optional)</span>
            <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="eg. bank transfer, UPI ref" />
          </label>
        )}
        {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
        <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save} disabled={busy || !valid}>
          {busy ? "Saving…" : `Add ${kind === "payout" ? "pay-in" : kind}`}
        </button>
      </div>
    </div>
  );
}

/** expanded row, above the tabs: money that has changed hands with this investor.
 * Annual income → what you paid them (returns); profit sharing → what they paid you (pay-ins).
 * Referral bonus paid to them is shown on either plan. */
export function PaidSummary({ inv, ledger, bonuses }: { inv: Investor; ledger: Ledger; bonuses: Bonus[] }) {
  const annual = inv.plan === "annual_income";
  const bonusPaid = bonuses.reduce((s, b) => s + (b.paid?.amount ?? 0), 0);
  const bonusDue = bonuses.filter((b) => b.status === "due").reduce((s, b) => s + b.amount, 0);
  const returnsCount = ledger.returns.filter((p) => p.paid).length;
  const payins = inv.entries.filter((e) => e.kind === "payout");
  const lastPayin = payins.reduce((d, e) => (e.date > d ? e.date : d), "");
  const lastReturn = inv.entries.filter((e) => e.kind === "return").reduce((d, e) => (e.date > d ? e.date : d), "");

  const tiles: { label: string; value: string; sub: string; cls: string; big?: boolean }[] = annual
    ? [
        { label: `You paid ${inv.first_name}`, value: money(ledger.returnsPaid + bonusPaid), sub: `returns ${money(ledger.returnsPaid)}${bonusPaid ? ` + referral bonus ${money(bonusPaid)}` : ""}`, cls: "text-primary", big: true },
        { label: "Returns paid", value: money(ledger.returnsPaid), sub: `${returnsCount} of ${ledger.returns.length} periods${lastReturn ? ` · last ${dateLabel(lastReturn)}` : ""}`, cls: "text-emerald-600 dark:text-emerald-400" },
        { label: "Returns due (not paid)", value: money(ledger.returnsDue), sub: `${ledger.returns.filter((p) => p.status === "due").length} period(s) past due`, cls: ledger.returnsDue > 0 ? "text-amber-600" : "text-heading" },
        { label: "Return a year", value: money((ledger.invested * (inv.annual_rate ?? 0)) / 100), sub: `${inv.annual_rate}% of ${money(ledger.invested)}`, cls: "text-heading" },
      ]
    : [
        { label: `${inv.first_name} paid you`, value: money(ledger.paidTotal), sub: `${payins.length} pay-in${payins.length === 1 ? "" : "s"}${lastPayin ? ` · last ${dateLabel(lastPayin)}` : ""}`, cls: "text-primary", big: true },
        { label: `Owner share earned (${inv.owner_share}%)`, value: money(ledger.ownerTotal), sub: `on ${money(ledger.months.reduce((s, m) => s + m.shared, 0))} shared profit`, cls: "text-heading" },
        { label: "Pay-in pending", value: money(ledger.pending), sub: ledger.pending > 0 ? `${ledger.months.filter((m) => m.pending > 0).length} month(s) not fully paid` : "all paid", cls: ledger.pending > 0 ? "text-amber-600" : "text-emerald-600 dark:text-emerald-400" },
        { label: `${inv.first_name}'s share (${inv.client_share}%)`, value: signed(ledger.clientTotal), sub: `total profit ${signed(ledger.cumProfit)}`, cls: tone(ledger.clientTotal) },
      ];
  if (bonuses.length)
    tiles.push({ label: "Referral bonus to them", value: money(bonusPaid), sub: bonusDue ? `due ${money(bonusDue)}` : `${bonuses.length} referred`, cls: bonusDue ? "text-amber-600" : "text-primary" });

  return (
    <div className={`mb-3 grid grid-cols-2 gap-2 ${tiles.length === 5 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
      {tiles.map((t) => (
        <div key={t.label} className={`rounded-xl border px-3.5 py-2.5 ${t.big ? "border-primary/40 bg-primary/5" : "border-border bg-card"}`}>
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{t.label}</div>
          <div className={`font-heading text-[17px] font-extrabold ${t.cls}`}>{t.value}</div>
          <div className="truncate text-[11px] text-muted" title={t.sub}>{t.sub}</div>
        </div>
      ))}
    </div>
  );
}

/** a picked file as a data: URL (what the API takes for a payment proof) */
function readFile(file: File) {
  return new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Could not read the file"));
    r.readAsDataURL(file);
  });
}

/* ───────────── referral bonus tab ───────────── */

const STATUS_CHIP = {
  paid: <Chip cls="bg-emerald-500/10 text-emerald-600"><CheckCircle2 size={11} className="mr-0.5 inline" />Bonus paid</Chip>,
  due: <Chip cls="bg-amber-500/10 text-amber-600"><Clock size={11} className="mr-0.5 inline" />Due · not paid</Chip>,
  upcoming: <Chip>Upcoming</Chip>,
};

export function ReferralTree({ inv, bonuses, onEdit, onProof, onDelete }: { inv: Investor; bonuses: Bonus[]; onEdit: (b: Bonus) => void; onProof: (e: Entry) => void; onDelete: (id: string, what: string) => void }) {
  const { readOnly } = useContext(LedgerView);
  const total = bonuses.reduce((s, b) => s + (b.paid?.amount ?? b.amount), 0);
  const paid = bonuses.reduce((s, b) => s + (b.paid?.amount ?? 0), 0);
  const due = bonuses.filter((b) => b.status === "due").reduce((s, b) => s + b.amount, 0);
  return (
    <div className="rounded-xl border border-primary/25 bg-primary/[0.03] px-4 py-3">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[13px]">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white"><Gift size={13} /></span>
        <b className="text-heading">{inv.first_name} {inv.last_name}</b>
        <span className="text-muted">· referral bonus</span>
        <Chip cls="bg-primary/10 text-primary">{bonuses.length} referred</Chip>
        <span className="text-body">Total <b className="text-heading">{money(total)}</b></span>
        <span className="text-body">Paid <b className="text-emerald-600 dark:text-emerald-400">{money(paid)}</b></span>
        {due > 0 && <span className="text-body">Due <b className="text-amber-600">{money(due)}</b></span>}
      </div>
      {!bonuses.length ? (
        <p className="pl-8 text-[12.5px] text-muted">Nobody referred yet.{!readOnly && ` When you add an investor, tick “Is referral” and choose ${inv.first_name} — their bonus shows up here.`}</p>
      ) : (
        <Tree>
          {bonuses.map((b, i) => {
            const r = b.referred;
            return (
              <Node
                key={r.id}
                last={i === bonuses.length - 1}
                label={
                  <span className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-primary"><UserPlus size={13} /></span>
                    <b className="text-heading">{r.first_name} {r.last_name}</b>
                    <PlanChip inv={r} />
                    {STATUS_CHIP[b.status]}
                  </span>
                }
              >
                <div className="ml-1 mt-1 rounded-xl border border-border bg-card/70 p-3">
                  <div className="grid gap-2 text-[12.5px] sm:grid-cols-3">
                    <div className="rounded-lg bg-surface-alt/60 px-3 py-2">
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">New investor joined</div>
                      <div className="font-semibold text-heading">{dateLabel(r.investment_date)}</div>
                      <div className="text-body">invested {money(r.investment_amount)}</div>
                    </div>
                    <div className="rounded-lg bg-surface-alt/60 px-3 py-2">
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">Their first payment</div>
                      <div className="font-semibold text-heading">{dateLabel(firstPaymentDate(r))}</div>
                      <div className="text-body">{r.plan === "annual_income" ? `Return 1 · after ${termLabel(r.return_term)}` : "first month-end profit"}</div>
                    </div>
                    <div className="rounded-lg bg-primary/10 px-3 py-2">
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-primary">Bonus month · {inv.first_name}</div>
                      <div className="font-semibold text-heading">{b.firstPayment ? `${monthLabel(b.firstPayment.slice(0, 7))} · ${dateLabel(b.firstPayment)}` : "—"}</div>
                      <div className="text-body">{pct(b.percent)} of {money(r.investment_amount)} = <b className="text-heading">{money(b.amount)}</b></div>
                      <div className="text-[11.5px] text-muted">paid with {b.reason}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    {b.paid ? (
                      <PaidLine e={b.paid} onProof={() => onProof(b.paid!)} onDelete={() => onDelete(b.paid!.id, `referral bonus for ${r.first_name}`)} />
                    ) : (
                      <span className="text-[12px] text-muted">Not paid yet{b.status === "due" ? " — it is due" : ""}.</span>
                    )}
                    {!readOnly && (
                      <button type="button" onClick={() => onEdit(b)}
                        className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[12px] font-semibold text-primary transition hover:border-primary hover:bg-primary/10">
                        <Pencil size={12} />{b.paid ? "Edit payment" : "Update payment"}
                      </button>
                    )}
                  </div>
                </div>
              </Node>
            );
          })}
        </Tree>
      )}
    </div>
  );
}

/** searchable investor picker (referral: who referred this investor) */
function InvestorPicker({ investors, value, onChange }: { investors: Investor[]; value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const chosen = investors.find((i) => i.id === value);
  const list = investors.filter((i) => `${i.first_name} ${i.last_name} ${i.plan === "annual_income" ? "annual income" : "profit sharing"}`.toLowerCase().includes(q.trim().toLowerCase()));
  if (chosen && !open)
    return (
      <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-primary bg-primary/5 px-3 py-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-[12px] font-bold uppercase text-primary">{chosen.first_name.charAt(0)}</span>
        <span className="flex-1">
          <span className="block text-[13px] font-semibold text-heading">{chosen.first_name} {chosen.last_name}</span>
          <PlanChip inv={chosen} />
        </span>
        <button type="button" title="Change" onClick={() => { setOpen(true); setQ(""); }} className="rounded-md p-1 text-muted hover:bg-surface-alt hover:text-heading"><X size={14} /></button>
      </div>
    );
  return (
    <div className="relative mt-1.5">
      <Search size={14} className="pointer-events-none absolute left-3.5 top-3.5 text-muted" />
      <input className={`${inputCls} mt-0 pl-9`} value={q} autoFocus={open} placeholder="Search investor name or plan"
        onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open && (
        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
          {!list.length && <p className="px-3 py-2.5 text-[12.5px] text-muted">No investor matches.</p>}
          {list.map((i) => (
            <button key={i.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(i.id); setOpen(false); }}
              className={`flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-surface-alt ${i.id === value ? "bg-primary/10" : ""}`}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[12px] font-bold uppercase text-primary">{i.first_name.charAt(0)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-heading">{i.first_name} {i.last_name}</span>
                <span className="text-[11px] text-muted">invested {money(i.investment_amount)} · {dateLabel(i.investment_date)}</span>
              </span>
              <PlanChip inv={i} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── return payment popup ───────────── */

/** a bonus as a one-period "return": principal = the new investor's investment, due on their first return */
function bonusPeriod(b: Bonus): ReturnPeriod {
  return { no: 0, start: b.referred.investment_date, due: b.firstPayment, principal: b.referred.investment_amount, percent: b.percent, amount: b.amount, paid: b.paid, status: b.status };
}

function ReturnPayment({ inv, period, bonus, onClose, onSaved }: { inv: Investor; period: ReturnPeriod; bonus?: Bonus; onClose: () => void; onSaved: () => void }) {
  const old = period.paid;
  const [percent, setPercent] = useState(String(old?.percent ?? period.percent));
  const [date, setDate] = useState(old?.date ?? today());
  const [method, setMethod] = useState(old?.method ?? "");
  const [proof, setProof] = useState<"ref" | "file">(old?.file_id ? "file" : "ref");
  const [ref, setRef] = useState(old?.ref ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState(old?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showOld, setShowOld] = useState(false);

  const p = Number(percent);
  const amount = Number.isFinite(p) ? Math.round(period.principal * p) / 100 : 0;
  const keepFile = proof === "file" && !file && !!old?.file_id;
  const valid = p > 0 && !!date && !!method && (proof === "ref" ? !!ref.trim() : !!file || keepFile);

  const pickFile = (f: File | null) => {
    setError("");
    if (f && f.size > 5 * 1024 * 1024) return setError("File must be under 5 MB");
    setFile(f);
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const data = file ? await readFile(file) : null;
      await api(`/${inv.id}/returns`, {
        method: "POST",
        body: JSON.stringify({
          period: period.due, period_start: period.start, percent: p, amount, date, method, note,
          ...(bonus ? { kind: "bonus", referral_id: bonus.referred.id } : {}),
          ref: proof === "ref" ? ref : "",
          file: proof === "file" && file && data ? { name: file.name, type: file.type, data } : null,
          keep_file: keepFile,
        }),
      });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
        <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">{bonus ? "Referral bonus" : `Return ${period.no}`} · {old ? "edit payment" : "record payment"}</div>
        <h2 className="font-heading text-[17px] font-bold text-heading">{inv.first_name} {inv.last_name}</h2>
        {bonus ? (
          <p className="mt-1 text-[12px] text-muted">
            For referring <b className="text-heading">{bonus.referred.first_name} {bonus.referred.last_name}</b> · {pct(bonus.percent)} of their {money(bonus.referred.investment_amount)} = <b className="text-heading">{money(bonus.amount)}</b> · due {dateLabel(bonus.firstPayment)}, with {bonus.reason}
          </p>
        ) : (
          <p className="mt-1 text-[12px] text-muted">
            {dateLabel(period.start)} → {dateLabel(period.due)} · {inv.annual_rate}% a year × {termLabel(inv.return_term)} = {pct(period.percent)} of {money(period.principal)} = <b className="text-heading">{money(period.amount)}</b>
          </p>
        )}
      </div>
      <div className="grid gap-4 px-6 py-5">
        <div className="grid grid-cols-2 gap-3">
          <label className={labelCls}>{bonus ? "Bonus given %" : "Return given %"}
            <input className={inputCls} inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, ""))} autoFocus />
            <span className="mt-1 block text-[11.5px] font-normal text-muted">= <b className="text-heading">{money(amount)}</b></span>
          </label>
          <label className={labelCls}>Paid on
            <DateInput className={inputCls} value={date} onChange={setDate} />
          </label>
        </div>
        <label className={labelCls}>Paid through
          <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">Choose…</option>
            {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        {method && (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-alt p-1">
              {([["ref", "Reference number"], ["file", "Upload payment proof"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setProof(k)}
                  className={`rounded-lg py-2 text-[13px] font-semibold transition ${proof === k ? "bg-card text-primary shadow-sm" : "text-body hover:text-heading"}`}>{l}</button>
              ))}
            </div>
            {proof === "ref" ? (
              <label className={labelCls}>Reference number
                <input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / transaction id" />
              </label>
            ) : (
              <div>
                <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-5 text-center transition hover:border-primary hover:bg-primary/5">
                  <Paperclip size={18} className="text-primary" />
                  <span className="text-[13px] font-semibold text-heading">{file ? file.name : keepFile ? `${old?.file_name} (uploaded)` : "Choose a screenshot or pdf"}</span>
                  <span className="text-[11.5px] text-muted">png / jpg / webp / pdf · up to 5 MB{keepFile ? " · choose another to replace" : ""}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
                </label>
                {keepFile && (
                  <button type="button" className="mt-2 text-[12px] font-semibold text-primary hover:underline" onClick={() => setShowOld((v) => !v)}>
                    {showOld ? "Hide" : "View"} uploaded document
                  </button>
                )}
                {keepFile && showOld && old && <div className="mt-2"><ProofView invId={inv.id} entry={old} /></div>}
              </div>
            )}
          </>
        )}
        <label className={labelCls}>Note <span className="font-normal text-muted">(optional)</span>
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
        <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={save} disabled={busy || !valid}>{busy ? "Saving…" : "Done"}</button>
      </div>
    </div>
  );
}

/* ───────────── page ───────────── */

export default function InvestorHistory() {
  const { user } = useAuth();
  const [investors, setInvestors] = useState<Investor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [updating, setUpdating] = useState<Investor | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Investor | null>(null);
  const [paying, setPaying] = useState<{ inv: Investor; period: ReturnPeriod; bonus?: Bonus } | null>(null);
  const [tab, setTab] = useState<Record<string, "history" | "referral">>({});
  const [proof, setProof] = useState<{ inv: Investor; entry: Entry } | null>(null);
  const [query, setQuery] = useState("");
  const [logins, setLogins] = useState<{ id: string; name: string; mobile: string; is_active: boolean }[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      setInvestors((await api<{ investors: Investor[] }>("")).investors);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<{ logins: { id: string; name: string; mobile: string; is_active: boolean }[] }>("/logins").then((d) => setLogins(d.logins)).catch(() => undefined);
  }, []);

  const ledgers = useMemo(() => new Map(investors.map((i) => [i.id, computeLedger(i)])), [investors]);
  const bonuses = useMemo(() => new Map(investors.map((i) => [i.id, referralBonuses(i, investors)])), [investors]);
  const bonusDue = (id: string) => (bonuses.get(id) ?? []).filter((b) => b.status === "due").reduce((s, b) => s + b.amount, 0);
  const totals = useMemo(() => {
    const ls = [...ledgers.values()];
    const sum = (f: (l: Ledger) => number) => ls.reduce((s, l) => s + f(l), 0);
    return { invested: sum((l) => l.invested), value: sum((l) => l.value), profit: sum((l) => l.cumProfit), owner: sum((l) => l.ownerTotal), paid: sum((l) => l.paidTotal), pending: sum((l) => l.pending), retPaid: sum((l) => l.returnsPaid), retDue: sum((l) => l.returnsDue),
      bonusPaid: [...bonuses.values()].flat().reduce((s, b) => s + (b.paid?.amount ?? 0), 0),
      bonusDue: [...bonuses.values()].flat().filter((b) => b.status === "due").reduce((s, b) => s + b.amount, 0) };
  }, [ledgers, bonuses]);

  if (user && user.role !== "subadmin" && !user.is_admin) return <Navigate to="/dashboard" replace />;

  const shown = investors.filter((i) => !query || `${i.first_name} ${i.last_name}`.toLowerCase().includes(query.toLowerCase()));
  const clientPct = Number(form?.client_share);
  const valid = !!form && form.first_name.trim() && Number(form.investment_amount) > 0 && !!form.investment_date
    && (form.plan === "annual_income" ? Number(form.annual_rate) > 0 : clientPct >= 0 && clientPct <= 100)
    && (!form.is_referral || (!!form.referred_by && Number(form.referral_percent) > 0 && Number(form.referral_percent) <= 100));

  const saveInvestor = async () => {
    if (!form) return;
    setSaving(true);
    setFormError("");
    try {
      const body = {
        first_name: form.first_name, last_name: form.last_name, note: form.note, plan: form.plan,
        login_id: form.login_id,
        referred_by: form.is_referral ? form.referred_by : "", referral_percent: form.is_referral ? Number(form.referral_percent) : null,
        ...(form.plan === "annual_income" ? { annual_rate: Number(form.annual_rate), return_term: form.return_term } : { client_share: clientPct, owner_share: 100 - clientPct }),
        investment_date: form.investment_date, investment_amount: Number(form.investment_amount),
      };
      await api(form.id ? `/${form.id}` : "", { method: form.id ? "PUT" : "POST", body: JSON.stringify(body) });
      setForm(null);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const removeInvestor = async () => {
    if (!confirmDelete) return;
    try {
      await api(`/${confirmDelete.id}`, { method: "DELETE" });
    } catch (e) {
      setError((e as Error).message);
    }
    setConfirmDelete(null);
    load();
  };

  const deleteEntry = async (inv: Investor, entryId: string, what: string) => {
    if (!window.confirm(`Delete the ${what} for ${inv.first_name}?`)) return;
    try {
      await api(`/${inv.id}/entries/${entryId}`, { method: "DELETE" });
    } catch (e) {
      setError((e as Error).message);
    }
    load();
  };

  const cards: [string, number, string][] = [
    ["Total invested", totals.invested, "text-heading"],
    ["Current value", totals.value, "text-heading"],
    ["Total profit", totals.profit, tone(totals.profit)],
    ["Returns paid", totals.retPaid, "text-sky-600 dark:text-sky-400"],
    ["Returns due", totals.retDue, totals.retDue > 0 ? "text-amber-600" : "text-heading"],
    ["Owner share earned", totals.owner, "text-violet-600 dark:text-violet-400"],
    ["Pay-in received", totals.paid, "text-emerald-600 dark:text-emerald-400"],
    ["Pay-in pending", totals.pending, totals.pending > 0 ? "text-amber-600" : "text-heading"],
    ["Referral bonus paid", totals.bonusPaid, "text-primary"],
    ["Referral bonus due", totals.bonusDue, totals.bonusDue > 0 ? "text-amber-600" : "text-heading"],
  ];

  return (
    <>
      <PageMeta title="Investor History | FinEdgeAlgo" description="Investors, their investments, monthly profit, pay-ins and payouts" />
      <div className="mx-auto w-full font-body lg:w-[95%]">
        <div className="nx-fade-up mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Investor History</h1>
            <p className="text-[13px] text-muted">Investments, month-end profit, profit-sharing pay-ins (client → you) and annual-income payouts (you → client). Sharing is taken only on profit above the previous peak — a loss is carried forward until it is won back.</p>
          </div>
          <button type="button" onClick={() => { setFormError(""); setForm({ ...EMPTY, investment_date: today() }); }} className="nx-btn nx-btn-primary h-10 px-5 text-[13px]">+ Add investor</button>
        </div>

        <div className="nx-fade-up mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          {cards.map(([label, v, cls]) => (
            <div key={label} className="rounded-xl border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
              <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</div>
              <div className={`mt-0.5 font-heading text-[18px] font-extrabold ${cls}`}>{label === "Total profit" ? signed(v) : money(v)}</div>
            </div>
          ))}
        </div>

        <div className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
            <span className="font-heading text-[15px] font-bold text-heading">Investors <span className="ml-1 rounded-full bg-surface-alt px-2 py-0.5 text-[11px] text-body">{investors.length}</span></span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name"
              className="h-9 w-64 rounded-full border border-border bg-surface-alt/50 px-4 text-[13px] text-heading focus:border-primary focus:outline-none" />
          </div>
          {error && <div className="m-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-[13px]">
              <thead>
                <tr className="bg-surface-alt text-left text-[11px] font-bold uppercase tracking-wide text-body">
                  <th className="w-10 px-3 py-2.5" />
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Surname</th>
                  <th className="px-3 py-2.5">Plan</th>
                  <th className="px-3 py-2.5">Investment date</th>
                  <th className="px-3 py-2.5 text-right">Investment</th>
                  <th className="px-3 py-2.5 text-right">Current value</th>
                  <th className="px-3 py-2.5 text-right">Pending</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && <tr><td colSpan={9} className="px-5 py-10 text-center text-muted">Loading…</td></tr>}
                {!loading && shown.length === 0 && <tr><td colSpan={9} className="px-5 py-10 text-center text-muted">{investors.length ? "No match." : "No investors yet — add one to start their history."}</td></tr>}
                {shown.map((i) => {
                  const l = ledgers.get(i.id)!;
                  const isOpen = !!open[i.id];
                  return (
                    <Fragment key={i.id}>
                      <tr className={`cursor-pointer transition-colors hover:bg-surface-alt/50 ${isOpen ? "bg-surface-alt/40" : ""}`} onClick={() => setOpen((o) => ({ ...o, [i.id]: !o[i.id] }))}>
                        <td className="px-3 py-3 text-muted"><ChevronRight size={16} className={`transition-transform ${isOpen ? "rotate-90 text-primary" : ""}`} /></td>
                        <td className="px-3 py-3">
                          <span className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 font-heading text-[13px] font-bold uppercase text-primary">{i.first_name.charAt(0)}</span>
                            <span>
                              <span className="block font-semibold text-heading">{i.first_name}</span>
                              {i.referred_by && investors.find((x) => x.id === i.referred_by) && (
                                <span className="flex items-center gap-1 text-[11px] text-primary"><Gift size={11} />via {investors.find((x) => x.id === i.referred_by)!.first_name}</span>
                              )}
                              {i.login_id && (
                                <span className="flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400" title="Sees this in their My Investment menu">
                                  <Link2 size={11} />{logins.find((l) => l.id === i.login_id)?.name ?? "login linked"}
                                </span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3 text-body">{i.last_name || "—"}</td>
                        <td className="px-3 py-3"><PlanChip inv={i} /></td>
                        <td className="px-3 py-3 text-body">{dateLabel(i.investment_date)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <b className="text-heading">{money(i.investment_amount)}</b>
                          {l.invested !== i.investment_amount && <div className="text-[11px] text-muted">total {money(l.invested)}</div>}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <b className="text-heading">{money(l.value)}</b>
                          <div className={`text-[11px] ${tone(l.cumProfit)}`}>{signed(l.cumProfit)}</div>
                        </td>
                        {(() => {
                          const pend = (i.plan === "annual_income" ? l.returnsDue : l.pending) + bonusDue(i.id);
                          return (
                            <td className={`px-3 py-3 text-right font-semibold tabular-nums ${pend > 0 ? "text-amber-600" : "text-muted"}`}>
                              {money(pend)}
                              <div className="text-[11px] font-normal text-muted">{i.plan === "annual_income" ? "returns due" : "pay-in due"}{bonusDue(i.id) > 0 ? " + bonus" : ""}</div>
                            </td>
                          );
                        })()}
                        <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                          <span className="flex justify-end gap-2">
                            <button type="button" className="nx-btn nx-btn-primary h-8 px-3 text-xs" onClick={() => setUpdating(i)}>Update history</button>
                            <button type="button" title="Edit" className="nx-btn nx-btn-outline h-8 px-2.5 text-xs"
                              onClick={() => { setFormError(""); setForm({ id: i.id, login_id: i.login_id || "", is_referral: !!i.referred_by, referred_by: i.referred_by || "", referral_percent: i.referral_percent != null ? String(i.referral_percent) : "", first_name: i.first_name, last_name: i.last_name, plan: i.plan, annual_rate: i.annual_rate != null ? String(i.annual_rate) : "", return_term: i.return_term || 3, client_share: String(i.client_share), investment_date: i.investment_date, investment_amount: String(i.investment_amount), note: i.note }); }}>
                              <Pencil size={13} />
                            </button>
                            <button type="button" title="Delete" className="nx-btn nx-btn-danger h-8 px-2.5 text-xs" onClick={() => setConfirmDelete(i)}><Trash2 size={13} /></button>
                          </span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={9} className="bg-card px-5 pb-4 pt-1">
                            {(() => {
                              const t = tab[i.id] ?? "history";
                              const bs = bonuses.get(i.id) ?? [];
                              const editBonus = (b: Bonus) => setPaying({ inv: i, period: bonusPeriod(b), bonus: b });
                              return (
                                <>
                                  <PaidSummary inv={i} ledger={l} bonuses={bs} />
                                  <div className="mb-2 flex gap-1">
                                    {([["history", "History", <CalendarDays key="h" size={14} />], ["referral", `Referral bonus (${bs.length})`, <Gift key="g" size={14} />]] as const).map(([k, l, icon]) => (
                                      <button key={k} type="button" onClick={() => setTab((x) => ({ ...x, [i.id]: k }))}
                                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition ${t === k ? "bg-primary text-white" : "bg-surface-alt text-body hover:text-heading"}`}>
                                        {icon}{l}
                                      </button>
                                    ))}
                                  </div>
                                  {t === "history" ? (
                                    <HistoryTree inv={i} ledger={l} bonuses={bs} onDelete={(id, what) => deleteEntry(i, id, what)} onReturn={(period) => setPaying({ inv: i, period })} onProof={(entry) => setProof({ inv: i, entry })} onBonus={editBonus} />
                                  ) : (
                                    <ReferralTree inv={i} bonuses={bs} onEdit={editBonus} onProof={(entry) => setProof({ inv: i, entry })} onDelete={(id, what) => deleteEntry(i, id, what)} />
                                  )}
                                </>
                              );
                            })()}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* add / edit investor */}
      <Modal isOpen={!!form} onClose={() => !saving && setForm(null)} className="m-4 max-w-[520px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {form && (
          <div>
            <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
              <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">Investor</div>
              <h2 className="font-heading text-[17px] font-bold text-heading">{form.id ? `Edit ${form.first_name}` : "Add investor"}</h2>
            </div>
            <div className="grid gap-4 px-6 py-5">
              <div className="grid grid-cols-2 gap-3">
                <label className={labelCls}>Name
                  <input className={inputCls} value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} autoFocus />
                </label>
                <label className={labelCls}>Surname
                  <input className={inputCls} value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
                </label>
              </div>
              <label className={labelCls}>Investor login <span className="font-normal text-muted">(they see this record in their “My Investment” menu)</span>
                <select className={inputCls} value={form.login_id} onChange={(e) => setForm({ ...form, login_id: e.target.value })}>
                  <option value="">Not linked</option>
                  {logins.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.mobile}{l.is_active ? "" : " (disabled)"}</option>)}
                  {form.login_id && !logins.some((l) => l.id === form.login_id) && <option value={form.login_id}>Linked login</option>}
                </select>
                {!logins.length && <span className="mt-1 block text-[11.5px] font-normal text-muted">No investor logins yet — create one on Investors → Investors.</span>}
              </label>
              <div>
                <div className={labelCls}>Investment plan</div>
                <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-surface-alt p-1">
                  {([["annual_income", "Annual income"], ["profit_sharing", "Profit sharing"]] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setForm({ ...form, plan: k })}
                      className={`rounded-lg py-2 text-[13px] font-semibold transition ${form.plan === k ? "bg-card text-primary shadow-sm" : "text-body hover:text-heading"}`}>{l}</button>
                  ))}
                </div>
              </div>
              {form.plan === "annual_income" ? (
                <>
                <div className="grid grid-cols-2 gap-3">
                  <label className={labelCls}>Annual income %
                    <input className={inputCls} inputMode="decimal" value={form.annual_rate} onChange={(e) => setForm({ ...form, annual_rate: e.target.value.replace(/[^\d.]/g, "") })} placeholder="eg. 12" />
                  </label>
                  <label className={labelCls}>Return term
                    <select className={inputCls} value={form.return_term} onChange={(e) => setForm({ ...form, return_term: Number(e.target.value) })}>
                      {TERMS.map((t) => <option key={t} value={t}>Every {termLabel(t)}</option>)}
                    </select>
                  </label>
                </div>
                {Number(form.annual_rate) > 0 && Number(form.investment_amount) > 0 && (
                  <p className="-mt-2 rounded-xl bg-sky-500/10 px-3 py-2 text-[12.5px] text-body">
                    1 year: <b className="text-heading">{money((Number(form.investment_amount) * Number(form.annual_rate)) / 100)}</b> · every {termLabel(form.return_term)}:{" "}
                    <b className="text-heading">{money(Math.round(Number(form.investment_amount) * Number(form.annual_rate) * form.return_term / 12) / 100)}</b>{" "}
                    ({pct((Number(form.annual_rate) * form.return_term) / 12)}) × {12 / form.return_term}
                  </p>
                )}
                </>
              ) : (
              <div className="grid grid-cols-2 gap-3">
                <label className={labelCls}>Client share %
                  <input className={inputCls} inputMode="decimal" value={form.client_share} onChange={(e) => setForm({ ...form, client_share: e.target.value.replace(/[^\d.]/g, "") })} />
                </label>
                <label className={labelCls}>Owner share %
                  <input className={`${inputCls} opacity-70`} disabled value={Number.isFinite(clientPct) && clientPct <= 100 ? String(Math.round((100 - clientPct) * 100) / 100) : ""} />
                </label>
              </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className={labelCls}>Investment date
                  <DateInput className={inputCls} value={form.investment_date} onChange={(v) => setForm({ ...form, investment_date: v })} />
                </label>
                <label className={labelCls}>Investment amount
                  <input className={inputCls} inputMode="decimal" value={form.investment_amount} onChange={(e) => setForm({ ...form, investment_amount: e.target.value.replace(/[^\d.]/g, "") })} />
                </label>
              </div>
              <div className={`rounded-xl border px-3.5 py-3 transition ${form.is_referral ? "border-primary/40 bg-primary/5" : "border-border"}`}>
                <label className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-heading">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.is_referral} onChange={(e) => setForm({ ...form, is_referral: e.target.checked })} />
                  <Gift size={14} className="text-primary" />Is referral
                  <span className="font-normal text-muted">(an existing investor brought them in)</span>
                </label>
                {form.is_referral && (
                  <div className="mt-3 grid gap-3">
                    <div className={labelCls}>Referred by
                      <InvestorPicker investors={investors.filter((x) => x.id !== form.id)} value={form.referred_by} onChange={(id) => setForm({ ...form, referred_by: id })} />
                    </div>
                    <label className={labelCls}>Referral bonus % <span className="font-normal text-muted">(of this investment, paid once)</span>
                      <input className={inputCls} inputMode="decimal" value={form.referral_percent} onChange={(e) => setForm({ ...form, referral_percent: e.target.value.replace(/[^\d.]/g, "") })} placeholder="eg. 1" />
                    </label>
                    {form.referred_by && Number(form.referral_percent) > 0 && Number(form.investment_amount) > 0 && form.investment_date && (() => {
                      const who = investors.find((x) => x.id === form.referred_by);
                      const when = who ? bonusDate({ plan: form.plan, return_term: form.return_term, investment_date: form.investment_date }, who) : { date: "", reason: "" };
                      const due = when.date;
                      return (
                        <p className="rounded-lg bg-primary/10 px-3 py-2 text-[12.5px] text-body">
                          <b className="text-heading">{who?.first_name}</b> gets <b className="text-primary">{money(Math.round(Number(form.investment_amount) * Number(form.referral_percent)) / 100)}</b> in{" "}
                          <b className="text-heading">{monthLabel(due.slice(0, 7))}</b> ({dateLabel(due)}, with {when.reason}).
                        </p>
                      );
                    })()}
                  </div>
                )}
              </div>
              <label className={labelCls}>Note <span className="font-normal text-muted">(optional)</span>
                <input className={inputCls} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </label>
              {formError && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{formError}</p>}
            </div>
            <div className="flex justify-end gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" onClick={saveInvestor} disabled={saving || !valid}>{saving ? "Saving…" : form.id ? "Save" : "Add investor"}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* update history */}
      <Modal isOpen={!!updating} onClose={() => setUpdating(null)} className="m-4 max-w-[560px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {updating && <UpdateHistory key={updating.id} inv={updating} onClose={() => setUpdating(null)} onSaved={() => { setOpen((o) => ({ ...o, [updating.id]: true })); load(); }} />}
      </Modal>

      {/* return payment */}
      <Modal isOpen={!!paying} onClose={() => setPaying(null)} className="m-4 max-w-[560px]" closeButtonClassName={closeCls}>
        {paying && <ReturnPayment key={paying.bonus ? `b${paying.bonus.referred.id}` : paying.period.due} inv={paying.inv} period={paying.period} bonus={paying.bonus} onClose={() => setPaying(null)} onSaved={load} />}
      </Modal>

      {/* payment proof */}
      <Modal isOpen={!!proof} onClose={() => setProof(null)} className="m-4 max-w-4xl p-6" closeButtonClassName={closeCls}>
        {proof && (
          <div>
            <h2 className="flex items-center gap-2 pr-10 font-heading text-[17px] font-bold text-heading"><FileText size={18} className="text-primary" />Payment proof · {proof.inv.first_name} {proof.inv.last_name}</h2>
            <p className="mb-3 mt-1 text-[12.5px] text-muted">
              Paid {dateLabel(proof.entry.date)} · {money(proof.entry.amount)} ({pct(proof.entry.percent ?? 0)}) · {proof.entry.method} · {proof.entry.file_name}
            </p>
            <ProofView invId={proof.inv.id} entry={proof.entry} />
          </div>
        )}
      </Modal>

      {/* delete investor */}
      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} className="m-4 max-w-[420px]">
        {confirmDelete && (
          <div className="p-6">
            <h2 className="font-heading text-[17px] font-bold text-heading">Delete {confirmDelete.first_name} {confirmDelete.last_name}?</h2>
            <p className="mt-2 text-[13px] text-body">Their whole history — investments, monthly profits, pay-ins and payouts — is deleted too. This cannot be undone.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-danger-solid h-10 px-6 text-[13px]" onClick={removeInvestor}>Delete</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
