import { useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { useAuth } from "../../context/AuthContext";
import { useSubscription } from "../../context/SubscriptionContext";
import { AlgoTradeCreditCard, AlgoTradeCreditCardSkeleton } from "./AlgoTradeCreditCard";
import type { AlgoTradePlan } from "./AlgoTradeCreditCard";

// Routes only algo-2_0 (8010) serves — ported over from old algo.trade (8000).
const ALGO2_API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";

function Stepper({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  return (
    <div className="inline-flex items-center gap-3 rounded-lg border border-border">
      <button
        type="button"
        onClick={() => onChange(Math.max(0, value - 1))}
        className="flex h-9 w-9 items-center justify-center text-lg text-body hover:bg-surface-alt/60"
      >
        −
      </button>
      <span className="w-6 text-center text-sm font-semibold text-heading">{value}</span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        className="flex h-9 w-9 items-center justify-center text-lg text-body hover:bg-surface-alt/60"
      >
        +
      </button>
    </div>
  );
}

function formatExpiry(days: number): string {
  const d = new Date(Date.now() + days * 86400000);
  return d.toLocaleString("en-IN", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
}

export interface AlgoTradeBuyLimitContext {
  tier: string;
  currentlyRunning: number;
  tierBalance: number;
  needed: number;
}

export function AlgoTradeBuyLimitModal({
  isOpen,
  onClose,
  onOpenWallet,
  context,
}: {
  isOpen: boolean;
  onClose: () => void;
  onOpenWallet: () => void;
  context?: AlgoTradeBuyLimitContext | null;
}) {
  const { token } = useAuth();
  const { algoWalletBalance, refresh } = useSubscription();
  const [plans, setPlans] = useState<AlgoTradePlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [qty, setQty] = useState<Record<string, number>>({ live_trade: 1, fast_forward: 1, forward_test: 1 });
  const [step, setStep] = useState<"pick" | "confirm">("pick");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      setStep("pick");
      setError("");
      // Pre-fill the specific tier that's actually short, to the exact number of extra
      // slots this activation needs — so the user isn't left guessing "how many do I buy?"
      if (context) {
        setQty((q) => ({ ...q, [context.tier]: Math.max(1, context.needed) }));
      }
    }
  }, [isOpen, context]);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      setPlansLoading(true);
      try {
        const [plansRes, ratesRes] = await Promise.all([
          fetch(`${ALGO2_API_BASE}/algotrade/subscription/plans`),
          fetch(`${ALGO2_API_BASE}/algotrade/subscription/buy-limit-rates`),
        ]);
        if (plansRes.ok) {
          const data = (await plansRes.json()) as AlgoTradePlan[];
          setPlans(data.sort((a, b) => a.sort_order - b.sort_order));
        }
        if (ratesRes.ok) {
          setRates((await ratesRes.json()) as Record<string, number>);
        }
      } catch {
        // keep empty
      } finally {
        setPlansLoading(false);
      }
    })();
  }, [isOpen]);

  const lineItems = plans
    .filter((p) => p.tier in rates && qty[p.tier] > 0)
    .map((p) => ({
      tier: p.tier,
      title: p.label,
      validityDays: p.validity_days,
      qtyValue: qty[p.tier],
      cost: qty[p.tier] * rates[p.tier],
    }));
  const totalRequired = lineItems.reduce((s, i) => s + i.cost, 0);
  const totalShortfall = Math.max(0, totalRequired - algoWalletBalance);
  const sufficient = totalShortfall === 0;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${ALGO2_API_BASE}/algotrade/subscription/buy-limit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          live_trade_qty: qty.live_trade,
          fast_forward_qty: qty.fast_forward,
          forward_test_qty: qty.forward_test,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data as { detail?: string })?.detail || "Failed to buy limit");
      refresh();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to buy limit");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className={step === "pick" ? "max-w-[1100px] p-6" : "max-w-[480px] p-0"}>
      {step === "pick" ? (
        <>
          <h2 className="mb-2 text-center text-2xl font-bold text-primary">Algo Trading Plan</h2>

          {context && (
            <div className="mb-6 rounded-lg bg-amber-500/10 px-4 py-3 text-center text-sm text-body">
              You have <span className="font-bold">{context.currentlyRunning}/{context.tierBalance}</span>{" "}
              {plans.find((p) => p.tier === context.tier)?.label ?? context.tier.replace(/_/g, " ")} slots used —
              you need <span className="font-bold">{context.needed}</span> more slot{context.needed === 1 ? "" : "s"} for this activation.
            </div>
          )}

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {plansLoading ? (
              <>
                <AlgoTradeCreditCardSkeleton />
                <AlgoTradeCreditCardSkeleton />
                <AlgoTradeCreditCardSkeleton />
              </>
            ) : (
              plans.map((plan) => (
                <AlgoTradeCreditCard
                  key={plan.plan_id}
                  plan={plan}
                  cta={
                    <div className="mt-4 space-y-2">
                      <p className="text-xs text-muted">Add Limit</p>
                      <div className="flex items-center justify-between">
                        <Stepper
                          value={qty[plan.tier]}
                          onChange={(next) => setQty((q) => ({ ...q, [plan.tier]: next }))}
                        />
                        <div className="text-right">
                          <div className="text-2xl font-bold text-heading">
                            {qty[plan.tier] * (rates[plan.tier] ?? 0)}
                          </div>
                          <div className="text-xs text-muted">Credits Required</div>
                        </div>
                      </div>
                    </div>
                  }
                />
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (qty.live_trade > 0 || qty.fast_forward > 0 || qty.forward_test > 0) setStep("confirm");
            }}
            disabled={qty.live_trade === 0 && qty.fast_forward === 0 && qty.forward_test === 0}
            className="mt-6 w-full rounded-lg bg-primary py-3 text-sm font-bold text-white hover:bg-primary disabled:opacity-50"
          >
            Get Limit
          </button>
        </>
      ) : (
        <div>
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <h2 className="text-lg font-bold text-heading">Execution Plan</h2>
          </div>

          <div className="px-6 py-4">
            {lineItems.map((item) => (
              <div key={item.tier} className="flex items-start justify-between border-b border-border py-3 last:border-0">
                <div>
                  <p className="font-medium text-heading">
                    {item.title} <span className="text-muted">x{item.qtyValue}</span>
                  </p>
                  <p className="text-xs text-muted">Validity {formatExpiry(item.validityDays)}</p>
                </div>
                <p className="font-semibold text-heading">{item.cost} credits</p>
              </div>
            ))}

            <div className="flex items-center justify-between pt-3">
              <span className="font-bold text-heading">Total Credits required</span>
              <span className="font-bold text-heading">{totalRequired} credits</span>
            </div>

            {!sufficient && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-amber-500/10 p-3">
                <div>
                  <p className="text-sm font-medium text-heading">You are running low on credits</p>
                  <p className="text-xs text-muted">You need {totalShortfall} credits more to proceed.</p>
                </div>
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="shrink-0 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary"
                >
                  Add Credits
                </button>
              </div>
            )}

            {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-body">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={!sufficient || submitting}
              className="rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary disabled:bg-surface-alt disabled:text-muted"
            >
              {submitting ? "Processing…" : `Get now for ${totalRequired} Credits`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
