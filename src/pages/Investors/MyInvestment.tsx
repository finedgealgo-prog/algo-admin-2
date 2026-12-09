// MyInvestment.tsx
// ────────────────
// Investor logins → "My Investment": the Investor History records the sub-admin linked to this login,
// read-only — plan, investments, the history tree (returns / monthly profit and pay-ins) and the
// referral bonus tab, with payment proofs. Backend: algo-2_0 api/routers/investor_ledger.py (/me).
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, FileText, Gift, Wallet } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import { HistoryTree, PlanChip, ProofView, ReferralTree } from "./InvestorHistory";
import { api, computeLedger, dateLabel, LEDGER_API, LedgerView, money, referralBonuses, signed, type Entry, type Investor } from "./investorLedger";

const VIEW = { readOnly: true, fileUrl: (_investorId: string, fileId: string) => `${LEDGER_API}/me/files/${fileId}` };
const noop = () => undefined;
const tone = (n: number) => (n > 0 ? "text-emerald-600 dark:text-emerald-400" : n < 0 ? "text-red-500" : "text-heading");

export default function MyInvestment() {
  const [data, setData] = useState<{ investors: Investor[]; referred: Investor[] } | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Record<string, "history" | "referral">>({});
  const [proof, setProof] = useState<{ inv: Investor; entry: Entry } | null>(null);

  useEffect(() => {
    api<{ investors: Investor[]; referred: Investor[] }>("/me").then(setData).catch((e) => setError((e as Error).message));
  }, []);

  const rows = useMemo(() => {
    if (!data) return [];
    const all = [...data.investors, ...data.referred];
    return data.investors.map((inv) => ({ inv, ledger: computeLedger(inv), bonuses: referralBonuses(inv, all) }));
  }, [data]);

  return (
    <LedgerView.Provider value={VIEW}>
      <PageMeta title="My Investment | FinEdgeAlgo" description="Your investment, returns, profit sharing and referral bonus" />
      <div className="mx-auto w-full font-body lg:w-[95%]">
        <div className="nx-fade-up mb-5">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">My Investment</h1>
          <p className="text-[13px] text-muted">Your investments, returns / profit sharing and referral bonus, with the payment details.</p>
        </div>

        {error && <div className="mb-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-[13px] text-red-500">{error}</div>}
        {!data && !error && <p className="py-10 text-center text-muted">Loading…</p>}
        {data && !rows.length && (
          <div className="rounded-xl border border-border bg-card px-5 py-10 text-center text-[13px] text-muted">No investment is linked to your login yet.</div>
        )}

        <div className="grid gap-5">
          {rows.map(({ inv, ledger, bonuses }) => {
            const annual = inv.plan === "annual_income";
            const bonusPaid = bonuses.reduce((s, b) => s + (b.paid?.amount ?? 0), 0);
            const cards: [string, string, string][] = annual
              ? [
                  ["Invested", money(ledger.invested), "text-heading"],
                  ["Returns received", money(ledger.returnsPaid), "text-emerald-600 dark:text-emerald-400"],
                  ["Returns due", money(ledger.returnsDue), ledger.returnsDue > 0 ? "text-amber-600" : "text-heading"],
                  ["Referral bonus received", money(bonusPaid), "text-primary"],
                ]
              : [
                  ["Invested", money(ledger.invested), "text-heading"],
                  ["Current value", money(ledger.value), "text-heading"],
                  ["Total profit", signed(ledger.cumProfit), tone(ledger.cumProfit)],
                  [`Your share (${inv.client_share}%)`, signed(ledger.clientTotal), tone(ledger.clientTotal)],
                  [`Paid to owner (${inv.owner_share}%)`, money(ledger.paidTotal), "text-violet-600 dark:text-violet-400"],
                  ["Pay-in pending", money(ledger.pending), ledger.pending > 0 ? "text-amber-600" : "text-heading"],
                  ["Referral bonus received", money(bonusPaid), "text-primary"],
                ];
            const t = tab[inv.id] ?? "history";
            return (
              <section key={inv.id} className="nx-fade-up overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Wallet size={18} /></span>
                    <div>
                      <div className="font-heading text-[16px] font-bold text-heading">{inv.first_name} {inv.last_name}</div>
                      <div className="text-[12px] text-muted">Invested {money(inv.investment_amount)} on {dateLabel(inv.investment_date)}</div>
                    </div>
                  </div>
                  <PlanChip inv={inv} />
                </div>

                <div className={`grid grid-cols-2 gap-3 px-5 pt-4 ${annual ? "md:grid-cols-4" : "md:grid-cols-4 xl:grid-cols-7"}`}>
                  {cards.map(([label, value, cls]) => (
                    <div key={label} className="rounded-xl border border-border px-4 py-3">
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</div>
                      <div className={`mt-0.5 font-heading text-[17px] font-extrabold ${cls}`}>{value}</div>
                    </div>
                  ))}
                </div>

                <div className="px-5 pb-5 pt-4">
                  <div className="mb-2 flex gap-1">
                    {([["history", "History", <CalendarDays key="h" size={14} />], ["referral", `Referral bonus (${bonuses.length})`, <Gift key="g" size={14} />]] as const).map(([k, l, icon]) => (
                      <button key={k} type="button" onClick={() => setTab((x) => ({ ...x, [inv.id]: k }))}
                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition ${t === k ? "bg-primary text-white" : "bg-surface-alt text-body hover:text-heading"}`}>
                        {icon}{l}
                      </button>
                    ))}
                  </div>
                  {t === "history" ? (
                    <HistoryTree inv={inv} ledger={ledger} bonuses={bonuses} onDelete={noop} onReturn={noop} onBonus={noop} onProof={(entry) => setProof({ inv, entry })} />
                  ) : (
                    <ReferralTree inv={inv} bonuses={bonuses} onEdit={noop} onDelete={noop} onProof={(entry) => setProof({ inv, entry })} />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <Modal isOpen={!!proof} onClose={() => setProof(null)} className="m-4 max-w-4xl p-6">
        {proof && (
          <div>
            <h2 className="flex items-center gap-2 pr-10 font-heading text-[17px] font-bold text-heading"><FileText size={18} className="text-primary" />Payment proof</h2>
            <p className="mb-3 mt-1 text-[12.5px] text-muted">{dateLabel(proof.entry.date)} · {money(proof.entry.amount)} · {proof.entry.method} · {proof.entry.file_name}</p>
            <ProofView invId={proof.inv.id} entry={proof.entry} />
          </div>
        )}
      </Modal>
    </LedgerView.Provider>
  );
}
