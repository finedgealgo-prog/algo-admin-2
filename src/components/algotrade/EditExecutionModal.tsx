import { useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import { Modal } from "../ui/modal";
import { ToggleSwitch, NativeSelect, TextInput, findTimeIndicator } from "../../pages/Backtest/Strategy";

type MonitoringMode = "ltp" | "candle_close" | "mid_candle";
const MONITORING_MODE_OPTIONS: { value: MonitoringMode; label: string }[] = [
  { value: "ltp", label: "on LTP" },
  { value: "candle_close", label: "on Candle Close" },
  { value: "mid_candle", label: "Mid Candle" },
];

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;

// ─── Types (mirrors _default_leg_execution_config in algo.trade/api.py) ───────

interface LegOrderBuffer {
  Type: string;
  Value: { TriggerBuffer: number; LimitBuffer: number };
}
interface LegOrderModification {
  ModificationFrequency?: number;
  ContinuousMonitoring?: string;
  MarketOrderAfter?: number;
}
interface LegOrder {
  Type: string;
  Value: { Buffer: LegOrderBuffer; Modification: LegOrderModification };
}
interface LegExecConfig {
  ProductType: string;
  ReferenceForTgtSL: string;
  EntryDelay: number;
  EntryOrder: LegOrder;
  ExitOrder: LegOrder;
}
interface BaseExecConfig {
  Multiplier: number;
  MonitoringMode: MonitoringMode;
  MarginAutoSquareOff: boolean;
  TimeDelta: number;
  StrategyExecutionTime?: string;
  // Real-order type for crypto (Delta) legs of a live (Algo Trade 2.0)
  // activation — shared with Edit Setup.
  OrderType: "Market" | "Limit";
}

function defaultLegConfig(): LegExecConfig {
  return {
    ProductType: "ProductType.NRML",
    ReferenceForTgtSL: "PriceReferenceType.Trigger",
    EntryDelay: 0,
    EntryOrder: {
      Type: "OrderType.Limit",
      Value: { Buffer: { Type: "BufferType.Points", Value: { TriggerBuffer: 0, LimitBuffer: 3 } }, Modification: { MarketOrderAfter: 40 } },
    },
    ExitOrder: {
      Type: "OrderType.Limit",
      Value: { Buffer: { Type: "BufferType.Points", Value: { TriggerBuffer: 0, LimitBuffer: 3 } }, Modification: { ModificationFrequency: 5, ContinuousMonitoring: "True", MarketOrderAfter: 1 } },
    },
  };
}

function mergeLegConfig(existing: unknown): LegExecConfig {
  const merged = defaultLegConfig();
  if (existing && typeof existing === "object") {
    const item = existing as Partial<LegExecConfig>;
    if (item.ProductType) merged.ProductType = item.ProductType;
    if (item.ReferenceForTgtSL) merged.ReferenceForTgtSL = item.ReferenceForTgtSL;
    if (item.EntryDelay !== undefined) merged.EntryDelay = Number(item.EntryDelay) || 0;
    if (item.EntryOrder) {
      merged.EntryOrder.Type = item.EntryOrder.Type || merged.EntryOrder.Type;
      merged.EntryOrder.Value.Buffer.Type = item.EntryOrder.Value?.Buffer?.Type || merged.EntryOrder.Value.Buffer.Type;
      merged.EntryOrder.Value.Buffer.Value.TriggerBuffer = Number(item.EntryOrder.Value?.Buffer?.Value?.TriggerBuffer ?? merged.EntryOrder.Value.Buffer.Value.TriggerBuffer);
      merged.EntryOrder.Value.Buffer.Value.LimitBuffer = Number(item.EntryOrder.Value?.Buffer?.Value?.LimitBuffer ?? merged.EntryOrder.Value.Buffer.Value.LimitBuffer);
    }
    if (item.ExitOrder) {
      merged.ExitOrder.Type = item.ExitOrder.Type || merged.ExitOrder.Type;
      merged.ExitOrder.Value.Buffer.Type = item.ExitOrder.Value?.Buffer?.Type || merged.ExitOrder.Value.Buffer.Type;
      merged.ExitOrder.Value.Buffer.Value.TriggerBuffer = Number(item.ExitOrder.Value?.Buffer?.Value?.TriggerBuffer ?? merged.ExitOrder.Value.Buffer.Value.TriggerBuffer);
      merged.ExitOrder.Value.Buffer.Value.LimitBuffer = Number(item.ExitOrder.Value?.Buffer?.Value?.LimitBuffer ?? merged.ExitOrder.Value.Buffer.Value.LimitBuffer);
      merged.ExitOrder.Value.Modification.ContinuousMonitoring = item.ExitOrder.Value?.Modification?.ContinuousMonitoring ?? merged.ExitOrder.Value.Modification.ContinuousMonitoring;
      merged.ExitOrder.Value.Modification.ModificationFrequency = Number(item.ExitOrder.Value?.Modification?.ModificationFrequency ?? merged.ExitOrder.Value.Modification.ModificationFrequency);
    }
  }
  return merged;
}

function cleanEnum(value: string | undefined, fallback: string): string {
  const normalized = String(value || fallback || "").trim();
  if (!normalized) return fallback;
  return normalized.includes(".") ? normalized.split(".").pop()! : normalized;
}

// ─── Modal ──────────────────────────────────────────────────────────────────

export default function EditExecutionModal({
  strategyId,
  strategyName,
  portfolioId,
  activationMode,
  onClose,
  onSaved,
}: {
  strategyId: string | null;
  strategyName: string;
  portfolioId: string;
  activationMode: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [legCount, setLegCount] = useState(0);
  const [legConfigs, setLegConfigs] = useState<LegExecConfig[]>([]);
  const [baseConfig, setBaseConfig] = useState<BaseExecConfig>({ Multiplier: 1, MonitoringMode: "candle_close", MarginAutoSquareOff: true, TimeDelta: 0, StrategyExecutionTime: "", OrderType: "Market" });
  const [activeLegIndex, setActiveLegIndex] = useState(0);
  const [copyPopoverLeg, setCopyPopoverLeg] = useState<number | null>(null);
  const [copySelected, setCopySelected] = useState<Set<number>>(new Set());
  // "Strategy execution time" is fine-tuning WITHIN the strategy's real entry
  // minute — HH:MM is locked to that minute, only the 00-59 seconds are editable.
  const [executionTimeBase, setExecutionTimeBase] = useState("");

  useEffect(() => {
    if (!strategyId) return;
    setLoading(true);
    setError("");
    setActiveLegIndex(0);
    authFetch(`${API_BASE}/strategy/${encodeURIComponent(strategyId)}`)
      .then(r => { if (!r.ok) throw new Error("Failed to load strategy"); return r.json(); })
      .then(doc => {
        const parentLegs: unknown[] = doc?.full_config?.strategy?.ListOfLegConfigs ?? [];
        const existingExtra = Array.isArray(doc?.execution_config_extra?.ListOfLegExecutionConfig) ? doc.execution_config_extra.ListOfLegExecutionConfig : [];
        const existingBase = doc?.execution_config_base && typeof doc.execution_config_base === "object" ? doc.execution_config_base : {};
        setLegCount(parentLegs.length);
        setLegConfigs(parentLegs.map((_, i) => mergeLegConfig(existingExtra[i])));

        // "Strategy execution time" fine-tunes WITHIN the strategy's real entry
        // minute — HH:MM is locked to that minute (EntryIndicators only stores
        // Hour/Minute, no seconds), only the seconds (00-59) are user-editable.
        const entryIndicator = findTimeIndicator(doc?.full_config?.strategy?.EntryIndicators);
        const entryHHMM = entryIndicator
          ? `${String(entryIndicator.Hour).padStart(2, "0")}:${String(entryIndicator.Minute).padStart(2, "0")}`
          : "";
        setExecutionTimeBase(entryHHMM);

        const savedTime = String(existingBase.StrategyExecutionTime || "");
        const savedSeconds = savedTime.startsWith(entryHHMM) ? savedTime.slice(6, 8) : "";
        const derivedEntryTime = entryHHMM ? `${entryHHMM}:${savedSeconds || "00"}` : savedTime;

        setBaseConfig({
          Multiplier: Number(existingBase.Multiplier) || 1,
          MonitoringMode: MONITORING_MODE_OPTIONS.some(o => o.value === existingBase.MonitoringMode)
            ? existingBase.MonitoringMode
            : (existingBase.LikeBacktester === false ? "ltp" : "candle_close"),
          MarginAutoSquareOff: existingBase.MarginAutoSquareOff !== false,
          TimeDelta: Number(existingBase.TimeDelta) || 0,
          StrategyExecutionTime: derivedEntryTime,
          OrderType: String(existingBase.OrderType || "").toLowerCase() === "limit" ? "Limit" : "Market",
        });
      })
      .catch(e => setError(e instanceof Error ? e.message : "Failed to load strategy"))
      .finally(() => setLoading(false));
  }, [strategyId]);

  const activeLeg = legConfigs[activeLegIndex];
  const showMisWarning = cleanEnum(activeLeg?.ProductType, "NRML") === "MIS";
  // MPP (Market Price Protection) walks live bid/ask depth to fill immediately —
  // no buffer/limit price to configure, and no pending order to periodically
  // re-place, so those fields only make sense for "Limit".
  const entryIsLimit = cleanEnum(activeLeg?.EntryOrder?.Type, "Limit") === "Limit";
  const exitIsLimit = cleanEnum(activeLeg?.ExitOrder?.Type, "Limit") === "Limit";

  function updateActiveLeg(patch: (leg: LegExecConfig) => LegExecConfig) {
    setLegConfigs(prev => prev.map((leg, i) => (i === activeLegIndex ? patch(leg) : leg)));
  }

  function applyCopyToLegs() {
    if (!activeLeg || copySelected.size === 0) return;
    const source = JSON.parse(JSON.stringify(activeLeg)) as LegExecConfig;
    setLegConfigs(prev => prev.map((leg, i) => (copySelected.has(i) ? JSON.parse(JSON.stringify(source)) : leg)));
    setCopyPopoverLeg(null);
    setCopySelected(new Set());
  }

  async function handleSave() {
    if (!strategyId) return;
    setSaving(true);
    setError("");
    try {
      const res = await authFetch(`${API_BASE}/portfolio/execution-settings/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portfolio_id: portfolioId,
          source_strategy_id: strategyId,
          activation_mode: activationMode,
          execution_settings: {
            execution_config_base: baseConfig,
            execution_config_extra: { ListOfLegExecutionConfig: legConfigs },
          },
        }),
      });
      if (!res.ok) throw new Error("Failed to save execution settings");
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save execution settings");
    } finally {
      setSaving(false);
    }
  }

  if (!strategyId) return null;

  return (
    <Modal isOpen onClose={onClose} showCloseButton={false} className="max-w-4xl m-4 p-0">
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <span className="text-base font-bold text-heading">Edit execution for {strategyName}</span>
          <button type="button" onClick={onClose} className="text-muted hover:text-body">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-5 w-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          {loading && <p className="text-sm text-muted">Loading configuration…</p>}
          {error && <p className="mb-3 text-sm text-red-500">{error}</p>}

          {!loading && legCount > 0 && (
            <>
              {/* Warning banner */}
              <div className="mb-2 flex items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-amber-600">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="h-4 w-4 shrink-0">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
                </svg>
                <p className="text-xs">Your limit and stop-loss limit orders will be monitored for 50 seconds. If the order remains open after this period, it will be cancelled and the strategy will be marked as an error.</p>
              </div>
              <a href="#" onClick={e => e.preventDefault()} className="text-xs font-medium text-primary underline">Learn more about execution settings</a>

              {showMisWarning && (
                <p className="mt-2 text-xs font-medium text-red-500">For MIS Orders, Exit time should be strictly less than 15:24</p>
              )}

              {/* Settings row */}
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2.5">
                  <span className="text-xs text-body">Auto Sq Off on Margin Error</span>
                  <ToggleSwitch enabled={baseConfig.MarginAutoSquareOff} onToggle={() => setBaseConfig(b => ({ ...b, MarginAutoSquareOff: !b.MarginAutoSquareOff }))} />
                </div>
                <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5">
                  <span className="text-xs text-body">Trade monitoring</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {MONITORING_MODE_OPTIONS.map(opt => {
                      const selected = baseConfig.MonitoringMode === opt.value;
                      return (
                        <button key={opt.value} type="button"
                          onClick={() => setBaseConfig(b => ({ ...b, MonitoringMode: opt.value }))}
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
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5">
                  <span className="text-xs text-body">Order Type <span className="text-muted">(crypto real orders)</span></span>
                  <div className="flex rounded-lg border border-border overflow-hidden text-xs font-medium">
                    {(["Market", "Limit"] as const).map((t, i) => (
                      <button key={t} type="button" onClick={() => setBaseConfig(b => ({ ...b, OrderType: t }))}
                        className={`px-3 py-1 transition-colors ${i > 0 ? "border-l border-border" : ""} ${
                          baseConfig.OrderType === t ? "bg-primary text-white" : "bg-card text-body hover:bg-surface-alt/60"
                        }`}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5">
                  <span className="w-[92px] text-xs text-body">Strategy execution time</span>
                  <input type="time" step={1} value={baseConfig.StrategyExecutionTime ?? ""}
                    min={executionTimeBase ? `${executionTimeBase}:00` : undefined}
                    max={executionTimeBase ? `${executionTimeBase}:59` : undefined}
                    onChange={e => {
                      const next = e.target.value;
                      // Lock HH:MM to the strategy's real entry minute — only the
                      // seconds (00-59) are actually adjustable here.
                      if (executionTimeBase && !next.startsWith(executionTimeBase)) {
                        const seconds = next.slice(6, 8) || "00";
                        setBaseConfig(b => ({ ...b, StrategyExecutionTime: `${executionTimeBase}:${seconds}` }));
                        return;
                      }
                      setBaseConfig(b => ({ ...b, StrategyExecutionTime: next }));
                    }}
                    className="h-8 w-32 rounded-md border border-border bg-card px-2 text-xs text-body outline-hidden transition focus:border-primary focus:ring-3 focus:ring-primary/10" />
                </div>
              </div>

              {/* Leg tabs */}
              {legCount > 1 && (
                <div className="mt-4 flex border-b border-border text-sm">
                  {Array.from({ length: legCount }).map((_, i) => (
                    <button key={i} type="button" onClick={() => setActiveLegIndex(i)}
                      className={`px-4 pb-2.5 pt-1.5 font-medium transition-colors ${i === activeLegIndex ? "border-b-2 border-primary text-primary" : "text-muted hover:text-body"}`}>
                      Leg {i + 1}
                    </button>
                  ))}
                </div>
              )}

              {/* Active leg panel */}
              {activeLeg && (
                <div className="mt-4 rounded-lg border border-border p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm font-bold text-heading">Leg {activeLegIndex + 1}</span>
                    {legCount > 1 && (
                      <div className="relative">
                        <button type="button"
                          onClick={() => { setCopyPopoverLeg(v => (v === activeLegIndex ? null : activeLegIndex)); setCopySelected(new Set()); }}
                          className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="h-3.5 w-3.5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 7.5V6.108c0-1.135.845-2.098 1.976-2.192.373-.03.748-.057 1.123-.08M15.75 18H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08M15.75 18.75v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5A3.375 3.375 0 006.375 7.5H5.25m11.9-3.664A2.251 2.251 0 0015 2.25h-1.5a2.251 2.251 0 00-2.15 1.586m5.8 0c.065.21.1.433.1.664v.75h-6V4.5c0-.231.035-.454.1-.664M6.75 7.5H4.875c-.621 0-1.125.504-1.125 1.125v12c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V16.5a9 9 0 00-9-9z" />
                          </svg>
                          Copy To Legs
                        </button>
                        {copyPopoverLeg === activeLegIndex && (
                          <div className="absolute right-0 top-full z-10 mt-2 w-48 rounded-lg border border-border bg-card p-3 shadow-xl">
                            <p className="mb-2 text-xs text-muted">Settings will be applied to the selected legs</p>
                            <div className="flex flex-col gap-2">
                              {Array.from({ length: legCount }).map((_, i) => i !== activeLegIndex && (
                                <label key={i} className="flex cursor-pointer items-center gap-2 text-xs text-body">
                                  <input type="checkbox" checked={copySelected.has(i)}
                                    onChange={e => setCopySelected(prev => { const next = new Set(prev); if (e.target.checked) next.add(i); else next.delete(i); return next; })}
                                    className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary" />
                                  Leg {i + 1}
                                </label>
                              ))}
                            </div>
                            <button type="button" disabled={copySelected.size === 0} onClick={applyCopyToLegs}
                              className="mt-3 w-full rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 hover:bg-primary">
                              Apply to Selected Legs
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                    {/* Column 1 */}
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-body">NRML/MIS</span>
                        <NativeSelect
                          value={cleanEnum(activeLeg.ProductType, "NRML")}
                          options={[{ value: "NRML", label: "NRML" }, { value: "MIS", label: "MIS" }]}
                          onChange={v => updateActiveLeg(leg => ({ ...leg, ProductType: `ProductType.${v}` }))}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-body">Tgt/SL Ref Price</span>
                        <NativeSelect
                          value={cleanEnum(activeLeg.ReferenceForTgtSL, "Trigger") === "Trade" ? "Traded" : cleanEnum(activeLeg.ReferenceForTgtSL, "Trigger")}
                          options={[{ value: "Traded", label: "Traded" }, { value: "Trigger", label: "Trigger" }]}
                          onChange={v => updateActiveLeg(leg => ({ ...leg, ReferenceForTgtSL: v === "Traded" ? "PriceReferenceType.Trade" : "PriceReferenceType.Trigger" }))}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-body">Delay entry by</span>
                        <div className="flex items-center gap-1.5">
                          <TextInput type="number" value={String(activeLeg.EntryDelay)} onChange={v => updateActiveLeg(leg => ({ ...leg, EntryDelay: Number(v) || 0 }))} className="h-8 w-16 text-xs" />
                          <span className="text-xs text-muted">sec</span>
                        </div>
                      </div>
                    </div>

                    {/* Column 2: Entry */}
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-body">Entry Order Type</span>
                        <NativeSelect
                          value={entryIsLimit ? "Limit" : "MPP"}
                          options={[{ value: "Limit", label: "Limit" }, { value: "MPP", label: "MPP" }]}
                          onChange={v => updateActiveLeg(leg => ({ ...leg, EntryOrder: { ...leg.EntryOrder, Type: v === "MPP" ? "OrderType.MPP" : "OrderType.Limit" } }))}
                        />
                      </div>
                      {entryIsLimit && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Buffer type</span>
                            <NativeSelect
                              value={cleanEnum(activeLeg.EntryOrder.Value.Buffer.Type, "Points") === "Percentage" ? "%" : "Points"}
                              options={[{ value: "Points", label: "Points" }, { value: "%", label: "%" }]}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, EntryOrder: { ...leg.EntryOrder, Value: { ...leg.EntryOrder.Value, Buffer: { ...leg.EntryOrder.Value.Buffer, Type: v === "%" ? "BufferType.Percentage" : "BufferType.Points" } } } }))}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Trigger buffer</span>
                            <TextInput type="number" value={String(activeLeg.EntryOrder.Value.Buffer.Value.TriggerBuffer)}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, EntryOrder: { ...leg.EntryOrder, Value: { ...leg.EntryOrder.Value, Buffer: { ...leg.EntryOrder.Value.Buffer, Value: { ...leg.EntryOrder.Value.Buffer.Value, TriggerBuffer: Number(v) || 0 } } } } }))}
                              className="h-8 w-16 text-xs" />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Limit buffer</span>
                            <TextInput type="number" value={String(activeLeg.EntryOrder.Value.Buffer.Value.LimitBuffer)}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, EntryOrder: { ...leg.EntryOrder, Value: { ...leg.EntryOrder.Value, Buffer: { ...leg.EntryOrder.Value.Buffer, Value: { ...leg.EntryOrder.Value.Buffer.Value, LimitBuffer: Number(v) || 0 } } } } }))}
                              className="h-8 w-16 text-xs" />
                          </div>
                        </>
                      )}
                    </div>

                    {/* Column 3: Exit */}
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-body">Exit Order Type</span>
                        <NativeSelect
                          value={exitIsLimit ? "Limit" : "MPP"}
                          options={[{ value: "Limit", label: "Limit" }, { value: "MPP", label: "MPP" }]}
                          onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Type: v === "MPP" ? "OrderType.MPP" : "OrderType.Limit" } }))}
                        />
                      </div>
                      {exitIsLimit && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Buffer type</span>
                            <NativeSelect
                              value={cleanEnum(activeLeg.ExitOrder.Value.Buffer.Type, "Points") === "Percentage" ? "%" : "Points"}
                              options={[{ value: "Points", label: "Points" }, { value: "%", label: "%" }]}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Value: { ...leg.ExitOrder.Value, Buffer: { ...leg.ExitOrder.Value.Buffer, Type: v === "%" ? "BufferType.Percentage" : "BufferType.Points" } } } }))}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Trigger buffer</span>
                            <TextInput type="number" value={String(activeLeg.ExitOrder.Value.Buffer.Value.TriggerBuffer)}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Value: { ...leg.ExitOrder.Value, Buffer: { ...leg.ExitOrder.Value.Buffer, Value: { ...leg.ExitOrder.Value.Buffer.Value, TriggerBuffer: Number(v) || 0 } } } } }))}
                              className="h-8 w-16 text-xs" />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Limit buffer</span>
                            <TextInput type="number" value={String(activeLeg.ExitOrder.Value.Buffer.Value.LimitBuffer)}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Value: { ...leg.ExitOrder.Value, Buffer: { ...leg.ExitOrder.Value.Buffer, Value: { ...leg.ExitOrder.Value.Buffer.Value, LimitBuffer: Number(v) || 0 } } } } }))}
                              className="h-8 w-16 text-xs" />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Monitoring</span>
                            <NativeSelect
                              value={activeLeg.ExitOrder.Value.Modification.ContinuousMonitoring === "True" ? "Continuous" : "Delayed"}
                              options={[{ value: "Continuous", label: "Continuous" }, { value: "Delayed", label: "Delayed" }]}
                              onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Value: { ...leg.ExitOrder.Value, Modification: { ...leg.ExitOrder.Value.Modification, ContinuousMonitoring: v === "Continuous" ? "True" : "False" } } } }))}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-body">Frequency</span>
                            <div className="flex items-center gap-1.5">
                              <TextInput type="number" value={String(activeLeg.ExitOrder.Value.Modification.ModificationFrequency ?? 5)}
                                onChange={v => updateActiveLeg(leg => ({ ...leg, ExitOrder: { ...leg.ExitOrder, Value: { ...leg.ExitOrder.Value, Modification: { ...leg.ExitOrder.Value.Modification, ModificationFrequency: Math.max(1, Number(v) || 5) } } } }))}
                                className="h-8 w-16 text-xs" />
                              <span className="text-xs text-muted">sec</span>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {!loading && legCount === 0 && !error && (
            <p className="text-sm text-muted">No parent legs found for this strategy.</p>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 border-t border-border px-5 py-3.5">
          <button type="button" onClick={onClose}
            className="h-9 rounded-lg border border-border px-4 text-sm font-medium text-body hover:bg-surface-alt/60">
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving || loading || legCount === 0}
            className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Saving…" : "Update Execution Settings"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
