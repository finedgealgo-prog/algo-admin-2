import { lazy, Suspense } from "react";
import { Modal } from "../ui/modal";

// The /algo/strategy builder itself, in its embedded (popup) mode — same
// design, values loaded from the saved strategy, Cancel + Update footer.
// Lazy so the large builder only loads when a strategy is actually edited.
const BacktestStrategy = lazy(() => import("../../pages/Backtest/Strategy"));

export default function StrategyEditModal({
  strategyId,
  onClose,
  onUpdated,
}: {
  strategyId: string | null;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  if (!strategyId) return null;
  return (
    <Modal isOpen onClose={onClose} showCloseButton={false} className="m-4 w-[96vw] max-w-[1500px] p-0">
      <div className="max-h-[92vh] overflow-y-auto rounded-2xl bg-card">
        <Suspense fallback={<div className="p-10 text-center text-sm text-muted">Loading strategy…</div>}>
          <BacktestStrategy
            key={strategyId}
            editStrategyId={strategyId}
            embedded
            onCancel={onClose}
            onUpdated={() => {
              onUpdated?.();
              onClose();
            }}
          />
        </Suspense>
      </div>
    </Modal>
  );
}
