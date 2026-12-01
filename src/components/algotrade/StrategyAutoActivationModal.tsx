import { useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import { Modal } from "../ui/modal";

interface BrokerConfig { _id: string; name: string; broker?: string; broker_name?: string }

export interface StrategyAutoActivationSettings {
  broker_scope_id: string;
  qty_multiplier: number;
  slippage_pct: number;
}

// Auto Activate for a single strategy (Fast Forward 2.0 / Algo Trade 2.0
// Strategies tab): activated by the backend every day at 5:31 PM IST on the
// days its Edit Setup execution days allow.
export default function StrategyAutoActivationModal({
  strategyId,
  strategyName,
  activationMode,
  apiBase,
  deltaBrokersOnly = false,
  existing,
  onClose,
  onSave,
}: {
  strategyId: string;
  strategyName: string;
  activationMode: string;
  apiBase: string;
  deltaBrokersOnly?: boolean;
  existing?: Partial<StrategyAutoActivationSettings> | null;
  onClose: () => void;
  onSave: (settings: StrategyAutoActivationSettings) => Promise<void>;
}) {
  const [brokers, setBrokers] = useState<BrokerConfig[]>([]);
  const [brokerId, setBrokerId] = useState(existing?.broker_scope_id ?? "");
  const [qtyInput, setQtyInput] = useState(String(existing?.qty_multiplier ?? 1));
  const [slippageInput, setSlippageInput] = useState(String(existing?.slippage_pct ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    authFetch(`${apiBase}/broker-configurations?broker_type=${encodeURIComponent(activationMode)}`)
      .then(r => r.json())
      .then((data: { records?: BrokerConfig[] }) => {
        const list = Array.isArray(data?.records) ? data.records : [];
        setBrokers(deltaBrokersOnly ? list.filter(b => /delta/i.test(`${b.name ?? ""} ${b.broker ?? ""} ${b.broker_name ?? ""}`)) : list);
      })
      .catch(() => setBrokers([]));
    if (existing) return;
    // New setup: start from the strategy's own Edit Setup broker + multiplier.
    authFetch(`${apiBase}/strategy/${encodeURIComponent(strategyId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(doc => {
        if (!doc) return;
        if (doc.broker) setBrokerId(prev => prev || String(doc.broker));
        const mult = Number(doc?.execution_config_base?.Multiplier) || 1;
        setQtyInput(String(mult));
      })
      .catch(() => {});
  }, [apiBase, activationMode, deltaBrokersOnly, strategyId, existing]);

  async function handleSave() {
    const qty = Math.max(1, Math.floor(Number(qtyInput) || 0));
    const slip = Math.max(0, Number(slippageInput) || 0);
    if (!brokerId || !brokers.some(b => b._id === brokerId)) { setError("Select a broker"); return; }
    setSaving(true);
    setError("");
    try {
      await onSave({ broker_scope_id: brokerId, qty_multiplier: qty, slippage_pct: slip });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} showCloseButton={false} className="max-w-md m-4 p-0">
      <div className="rounded-2xl bg-card">
        <div className="border-b border-border px-5 py-4">
          <p className="text-base font-bold text-heading">Auto Activate — {strategyName}</p>
          <p className="mt-1 text-xs text-muted">Activates every day at 5:31 PM IST on this strategy's execution days.</p>
        </div>
        <div className="space-y-4 px-5 py-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-body">Broker</label>
            <select value={brokerId} onChange={e => setBrokerId(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading focus:border-primary focus:outline-none">
              <option value="">Select broker</option>
              {brokers.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-body">Qty Multiplier</label>
              <input type="number" min={1} value={qtyInput} onChange={e => setQtyInput(e.target.value)}
                className="h-10 w-full rounded-lg border border-border px-3 text-sm text-heading focus:border-primary focus:outline-none" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-body">Slippage %</label>
              <input type="number" min={0} step="0.1" value={slippageInput} onChange={e => setSlippageInput(e.target.value)}
                className="h-10 w-full rounded-lg border border-border px-3 text-sm text-heading focus:border-primary focus:outline-none" />
            </div>
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-body hover:bg-surface-alt/60">
            Cancel
          </button>
          <button type="button" onClick={() => void handleSave()} disabled={saving}
            className="rounded-lg bg-primary-dark px-4 py-2 text-sm font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">
            {saving ? "Saving…" : existing ? "Update Auto Activation" : "Enable Auto Activation"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
