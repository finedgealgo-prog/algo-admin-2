import { useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { useSubscription } from "../../context/SubscriptionContext";
import { AlgoTradeWalletPackageCard } from "./AlgoTradeWalletPackageCard";
import type { AlgoTradeWalletPackage } from "./AlgoTradeWalletPackageCard";

// Routes only algo-2_0 (8010) serves — ported over from old algo.trade (8000).
const ALGO2_API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";

export function AlgoTradeWalletModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { algoWalletBalance } = useSubscription();
  const [packages, setPackages] = useState<AlgoTradeWalletPackage[]>([]);
  const [comingSoonId, setComingSoonId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      try {
        const res = await fetch(`${ALGO2_API_BASE}/algotrade/wallet/packages`);
        if (res.ok) setPackages((await res.json()) as AlgoTradeWalletPackage[]);
      } catch {
        // keep empty — real payment isn't wired yet anyway
      }
    })();
  }, [isOpen]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-w-[1100px] p-8">
      <h2 className="text-center text-2xl font-bold text-heading">Add credits to your Wallet</h2>
      <p className="mt-1 text-center text-sm text-muted">Credits do not have any expiry</p>

      <div className="mt-5 flex items-center justify-center gap-2 text-sm text-body">
        <span className="text-lg">🪙</span>
        Your Credit Balance: <span className="font-bold text-heading">{algoWalletBalance}</span>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {packages.map((pkg) => (
          <AlgoTradeWalletPackageCard
            key={pkg.package_id}
            pkg={pkg}
            cta={
              <>
                <button
                  type="button"
                  onClick={() => setComingSoonId(pkg.package_id)}
                  className={`w-full rounded-lg py-2 text-sm font-semibold ${
                    pkg.most_popular
                      ? "bg-heading text-white hover:bg-heading"
                      : "border border-primary/25 text-primary hover:bg-primary/10"
                  }`}
                >
                  Buy Credits
                </button>
                {comingSoonId === pkg.package_id && (
                  <p className="mt-2 text-center text-xs text-muted">
                    Online payment coming soon — contact admin to add credits.
                  </p>
                )}
              </>
            }
          />
        ))}
      </div>

      <div className="mt-6 space-y-1 text-center text-xs text-muted">
        <p>Payments to FinEdge Algo will be billed in Indian Rupees and are subject to government tax and other prevailing charges.</p>
        <p>ⓘ The mentioned prices are exclusive of 18% GST</p>
        <p>
          To purchase credits in bulk contact:{" "}
          <a href="mailto:support@finedgealgo.com" className="text-primary hover:underline">
            Support
          </a>
        </p>
      </div>
    </Modal>
  );
}
