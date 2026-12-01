import { useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import { Modal } from "../ui/modal";

type MonitoringMode = "ltp" | "mid_candle" | "candle_close";
// Real-order type for crypto (Delta) legs of a live (Algo Trade 2.0)
// activation — execution_config_base.OrderType, shared with Edit Config.
type OrderType = "Market" | "Limit";
const ORDER_TYPE_OPTIONS: OrderType[] = ["Market", "Limit"];
const MONITORING_MODE_OPTIONS: { value: MonitoringMode; label: string }[] = [
  { value: "ltp", label: "on LTP" },
  { value: "mid_candle", label: "on Mid Candle" },
  { value: "candle_close", label: "on Candle Close" },
];

const ALL_DAYS = ["M", "T", "W", "Th", "F", "Sa", "Su"] as const;
type Day = (typeof ALL_DAYS)[number];
const DAY_TO_FULL: Record<Day, string> = {
  M: "monday", T: "tuesday", W: "wednesday", Th: "thursday", F: "friday", Sa: "saturday", Su: "sunday",
};

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;

interface BrokerConfig { _id: string; name: string; broker_type: string; }

export default function StrategySetupModal({
  strategyId,
  strategyName,
  activationMode,
  onClose,
  onSaved,
  apiBase = API_BASE,
  deltaBrokersOnly = false,
}: {
  strategyId: string | null;
  strategyName: string;
  activationMode: string;
  onClose: () => void;
  onSaved?: () => void;
  // Override for the broker-list + strategy-detail GETs below only — lets
  // FastForward2.tsx (algo-2_0, port 8010) point just those two calls at its
  // own backend while reusing this exact modal unchanged; every other caller
  // (old FastForward.tsx) omits it and keeps hitting API_BASE (8000) as before.
  apiBase?: string;
  // Algo Trade 2.0 (real crypto orders): list only Delta Exchange brokers.
  deltaBrokersOnly?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [qtyMultiplier, setQtyMultiplier] = useState(1);
  // Text the user is typing into the multiplier box — kept separate so the
  // field can be momentarily empty mid-edit; the real value is at least 1 (no upper limit).
  const [qtyInput, setQtyInput] = useState("1");
  useEffect(() => { setQtyInput(String(qtyMultiplier)); }, [qtyMultiplier]);
  const [monitoringMode, setMonitoringMode] = useState<MonitoringMode>("candle_close");
  const [orderType, setOrderType] = useState<OrderType>("Market");
  // Saved base keys this modal doesn't edit (e.g. Edit Config's
  // StrategyExecutionTime) — sent back unchanged so a save here keeps them.
  const [existingBase, setExistingBase] = useState<Record<string, unknown>>({});
  const [filterMode, setFilterMode] = useState<"Weekdays" | "DTE">("Weekdays");
  const [selectedDays, setSelectedDays] = useState<Set<Day>>(new Set(["M", "T", "W", "Th", "F"]));
  const [brokers, setBrokers] = useState<BrokerConfig[]>([]);
  const [brokerId, setBrokerId] = useState("");
  const [brokerError, setBrokerError] = useState(false);

  useEffect(() => {
    if (!strategyId) return;
    authFetch(`${apiBase}/broker-configurations?broker_type=${encodeURIComponent(activationMode)}`)
      .then(r => r.json())
      .then((data: { records?: BrokerConfig[] }) => {
        const list = Array.isArray(data?.records) ? data.records : [];
        setBrokers(deltaBrokersOnly ? list.filter((b: { name?: string; broker?: string; broker_name?: string }) => /delta/i.test(`${b.name ?? ""} ${b.broker ?? ""} ${b.broker_name ?? ""}`)) : list);
      })
      .catch(() => setBrokers([]));
  }, [strategyId, activationMode, apiBase, deltaBrokersOnly]);

  useEffect(() => {
    if (!strategyId) return;
    setLoading(true);
    setError("");
    authFetch(`${apiBase}/strategy/${encodeURIComponent(strategyId)}`)
      .then(r => { if (!r.ok) throw new Error("Failed to load strategy"); return r.json(); })
      .then(doc => {
        const base = doc?.execution_config_base && typeof doc.execution_config_base === "object" ? doc.execution_config_base : {};
        setQtyMultiplier(Number(base.Multiplier) || 1);
        setMonitoringMode(MONITORING_MODE_OPTIONS.some(o => o.value === base.MonitoringMode) ? base.MonitoringMode : "candle_close");
        setOrderType(String(base.OrderType || "").toLowerCase() === "limit" ? "Limit" : "Market");
        setExistingBase(base);
        setFilterMode(doc?.is_weekdays === false ? "DTE" : "Weekdays");
        const weekdaysMap = doc?.weekdays && typeof doc.weekdays === "object" ? doc.weekdays : {};
        const hasAny = ALL_DAYS.some(d => weekdaysMap[DAY_TO_FULL[d]]);
        setSelectedDays(hasAny ? new Set(ALL_DAYS.filter(d => weekdaysMap[DAY_TO_FULL[d]])) : new Set(["M", "T", "W", "Th", "F"]));
        setBrokerId(String(doc?.broker || ""));
      })
      .catch(e => setError(e instanceof Error ? e.message : "Failed to load strategy"))
      .finally(() => setLoading(false));
  }, [strategyId, apiBase]);

  function toggleDay(d: Day) {
    setSelectedDays(prev => {
      const next = new Set(prev);
      if (next.has(d)) next.delete(d); else next.add(d);
      return next;
    });
  }

  async function handleSave() {
    if (!strategyId) return;
    if (!brokerId) { setBrokerError(true); return; }
    setSaving(true);
    setError("");
    try {
      const weekdays = Object.fromEntries(ALL_DAYS.map(d => [DAY_TO_FULL[d], selectedDays.has(d)]));
      const res = await authFetch(`${API_BASE}/strategy/setup/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategy_id: strategyId,
          broker: brokerId,
          execution_settings: {
            execution_config_base: { ...existingBase, Multiplier: qtyMultiplier, MonitoringMode: monitoringMode, OrderType: orderType },
            is_weekdays: filterMode === "Weekdays",
            weekdays,
            dte: [],
          },
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { detail?: string }).detail || "Failed to save setup");
      }
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save setup");
    } finally {
      setSaving(false);
    }
  }

  if (!strategyId) return null;

  return (
    <Modal isOpen onClose={onClose} showCloseButton={false} className="max-w-md m-4 p-0">
      <div className="flex flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <span className="text-base font-bold text-heading">Setup for {strategyName}</span>
          <button type="button" onClick={onClose} className="text-muted hover:text-body">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-5 w-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col gap-4 px-5 py-4">
          {loading && <p className="text-sm text-muted">Loading…</p>}
          {error && <p className="text-sm text-red-500">{error}</p>}

          {!loading && (
            <>
              <div>
                <span className="mb-1.5 block text-xs font-medium text-body">Broker</span>
                <select
                  value={brokerId}
                  onChange={e => { setBrokerId(e.target.value); setBrokerError(false); }}
                  className={`h-9 w-full rounded-lg border px-3 text-sm text-body outline-none focus:ring-1 ${brokerError ? "border-red-500 focus:ring-red-500/30" : "border-border focus:border-primary focus:ring-primary/25"}`}>
                  <option value="">Select Broker</option>
                  {brokers.map(b => (
                    <option key={b._id} value={b._id}>{b.name}</option>
                  ))}
                </select>
                {brokerError && <span className="mt-1 block text-xs text-red-500">Please select a broker</span>}
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-body">Quantity Multiplier</span>
                <div className="flex w-fit items-center rounded-lg border border-border bg-surface-alt/60 overflow-hidden">
                  <button type="button" onClick={() => setQtyMultiplier(q => Math.max(1, q - 1))} disabled={qtyMultiplier <= 1}
                    className="w-8 h-8 flex items-center justify-center text-muted hover:bg-surface-alt disabled:opacity-40 border-r border-border font-medium">−</button>
                  <input type="text" inputMode="numeric" aria-label="Quantity multiplier"
                    value={qtyInput}
                    onChange={e => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setQtyInput(digits);
                      if (digits) setQtyMultiplier(Math.max(1, Number(digits)));
                    }}
                    onBlur={() => setQtyInput(String(qtyMultiplier))}
                    onFocus={e => e.target.select()}
                    className="w-16 h-8 bg-card text-center text-sm font-semibold text-heading outline-none focus:ring-2 focus:ring-inset focus:ring-primary" />
                  <button type="button" onClick={() => setQtyMultiplier(q => q + 1)}
                    className="w-8 h-8 flex items-center justify-center text-muted hover:bg-surface-alt disabled:opacity-40 border-l border-border font-medium">+</button>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-body">Trade monitoring</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {MONITORING_MODE_OPTIONS.map(opt => {
                    const selected = monitoringMode === opt.value;
                    return (
                      <button key={opt.value} type="button"
                        onClick={() => setMonitoringMode(opt.value)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          selected
                            ? "border-primary bg-primary/10 text-primary font-semibold"
                            : "border-border bg-card text-body hover:bg-surface-alt/60"
                        }`}>
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <a href="#" onClick={e => e.preventDefault()} className="mt-1.5 inline-block text-xs font-medium text-primary underline">Know more</a>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-body">Order Type <span className="font-normal text-muted">(crypto real orders)</span></span>
                <div className="flex w-fit rounded-lg border border-border overflow-hidden text-xs font-medium">
                  {ORDER_TYPE_OPTIONS.map((t, i) => (
                    <button key={t} type="button" onClick={() => setOrderType(t)}
                      className={`px-4 py-1.5 transition-colors ${i > 0 ? "border-l border-border" : ""} ${
                        orderType === t ? "bg-primary text-white" : "bg-card text-body hover:bg-surface-alt/60"
                      }`}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-body">Execution Days</span>
                <div className="flex w-fit rounded-lg border border-border overflow-hidden text-xs font-medium mb-2">
                  {(["Weekdays", "DTE"] as const).map((m, i) => (
                    <button key={m} type="button" onClick={() => setFilterMode(m)}
                      className={`px-3 py-[5px] transition-colors ${i === 0 ? "border-r border-border" : ""} ${filterMode === m ? "bg-primary/10 text-primary font-semibold" : "bg-card text-muted hover:bg-surface-alt/60"}`}>
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {ALL_DAYS.map(d => {
                    const on = selectedDays.has(d);
                    return (
                      <button key={d} type="button" onClick={() => toggleDay(d)}
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-semibold border transition-colors
                          ${on ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted hover:border-primary/25 hover:text-primary"}`}>
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-3 border-t border-border px-5 py-3.5">
          <button type="button" onClick={onClose}
            className="h-9 rounded-lg border border-border px-4 text-sm font-medium text-body hover:bg-surface-alt/60">
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving || loading}
            className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Saving…" : "Edit Setup"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
