// CryptoBacktestSettings.tsx
// ─────────────────────────
// "Portfolio Settings" list for the Crypto → Strategy Backtest page (AlgoTest's portfolio
// editor, in the FinEdgeAlgo app theme):
//   toolbar : ticker filter · Qty Multiplier (bulk) · DTE/Weekdays/Budget Days · Weekdays (bulk) · Slippage (bulk)
//   bar     : select-all checkbox, "n/N selected", Delete Selected
//   rows    : drag handle · checkbox · name + ticker • INTRADAY · multiplier · weekday circles · slippage %
// Bulk actions apply to the selected (checked) rows that pass the ticker filter.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { WEEKDAYS, WEEKDAY_SHORT, type SettingsRow, type Weekday, type Weekdays } from "./cryptoBacktestTypes";
import BacktestCheckbox from "./BacktestCheckbox";

const QTY_OPTIONS = Array.from({ length: 100 }, (_, i) => i + 1);
const NO_DAYS: Weekdays = {
  monday: false,
  tuesday: false,
  wednesday: false,
  thursday: false,
  friday: false,
  saturday: false,
  sunday: false,
};
const fieldCls =
  "rounded-xl border border-border bg-card px-3 py-1.5 text-[13px] text-heading transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60";

function ChevronDown() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-3.5 w-3.5 shrink-0">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/** Pill button + themed popover card; closes on outside click. */
function Dropdown({ label, children, align = "left" }: { label: ReactNode; children: (close: () => void) => ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition ${
          open ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-heading hover:border-primary hover:text-primary"
        }`}
      >
        {label}
        <ChevronDown />
      </button>
      {open && (
        <div className={`topmenu-card desktop-submenu-pop absolute z-40 mt-2 min-w-[190px] p-2 ${align === "right" ? "right-0" : "left-0"}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function DayCircle({ day, on, onClick, disabled }: { day: Weekday; on: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={day}
      className={`flex h-8 w-8 items-center justify-center rounded-full border text-[11.5px] font-semibold transition ${
        on
          ? "border-primary bg-primary text-white shadow-[0_6px_14px_-6px_rgb(var(--nx-primary-rgb)/0.8)]"
          : "border-border bg-card text-muted hover:border-primary hover:text-primary"
      } disabled:cursor-not-allowed disabled:opacity-50`}
    >
      {WEEKDAY_SHORT[day]}
    </button>
  );
}

/**
 * Slippage % box. Keeps what the user types as local text ("0.", "1.2" stay intact) and
 * pushes the number to the page only after typing pauses, on blur or on Enter, so each
 * keystroke doesn't re-run the whole backtest.
 */
function SlippageInput({ value, disabled, onCommit }: { value: number; disabled?: boolean; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  // Follow outside changes (bulk "Set %") unless the box already holds that number
  useEffect(() => {
    setDraft((d) => (Number(d) === value && d !== "" ? d : String(value)));
  }, [value]);

  const commit = (text: string) => {
    const v = Math.max(0, Number(text) || 0);
    if (v !== value) commitRef.current(v);
  };

  useEffect(() => {
    if (Number(draft) === value) return;
    const t = setTimeout(() => commit(draft), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label="Slippage percent"
      value={draft}
      disabled={disabled}
      onChange={(e) =>
        setDraft(
          e.target.value
            .replace(/[^0-9.]/g, "")
            .replace(/(\..*)\./g, "$1")
            .slice(0, 6),
        )
      }
      onBlur={() => {
        commit(draft);
        setDraft(String(Math.max(0, Number(draft) || 0)));
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      className={`${fieldCls} w-[76px] text-center`}
    />
  );
}

function ColHead({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{children}</div>;
}

type Props = {
  rows: SettingsRow[];
  onChange: (rows: SettingsRow[]) => void;
  /** Non-managers: strategies stay as the sub-admin configured them (no ticks, qty,
   *  run days, delete or reorder) — only slippage can be changed. */
  readOnly?: boolean;
};

export default function CryptoBacktestSettings({ rows, onChange, readOnly = false }: Props) {
  const [tickerFilter, setTickerFilter] = useState<string>("All");
  const [bulkDays, setBulkDays] = useState<Weekdays>({ ...NO_DAYS });
  const [bulkSlip, setBulkSlip] = useState<string>("0");
  const dragId = useRef<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const tickers = ["All", ...Array.from(new Set(rows.map((r) => r.ticker).filter(Boolean))).sort()];
  const visible = rows.filter((r) => tickerFilter === "All" || r.ticker === tickerFilter);
  const selectedCount = rows.filter((r) => r.checked).length;
  const allVisibleChecked = visible.length > 0 && visible.every((r) => r.checked);

  const patch = (id: string, p: Partial<SettingsRow>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const bulk = (p: Partial<SettingsRow>) => {
    const target = new Set(visible.filter((r) => r.checked).map((r) => r.id));
    onChange(rows.map((r) => (target.has(r.id) ? { ...r, ...p } : r)));
  };
  const toggleAllVisible = (checked: boolean) => {
    const ids = new Set(visible.map((r) => r.id));
    onChange(rows.map((r) => (ids.has(r.id) ? { ...r, checked } : r)));
  };
  const deleteSelected = () => {
    const n = rows.filter((r) => r.checked).length;
    if (!n) return;
    if (!window.confirm(`Remove ${n} selected strateg${n === 1 ? "y" : "ies"} from this backtest view?`)) return;
    onChange(rows.filter((r) => !r.checked));
  };
  const moveRow = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const next = [...rows];
    const from = next.findIndex((r) => r.id === fromId);
    const to = next.findIndex((r) => r.id === toId);
    if (from < 0 || to < 0) return;
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  // same 4-column grid for toolbar and rows so controls sit under their headers
  const grid = "grid grid-cols-[minmax(250px,1.5fr)_minmax(110px,0.6fr)_minmax(290px,1.2fr)_minmax(130px,0.7fr)] items-center gap-4";

  return (
    <div className="font-body text-body">
      <div className="overflow-x-auto">
        <div className="min-w-[860px]">
          {/* Toolbar */}
          <div className={`${grid} mb-3 px-4`}>
            <div>
              <ColHead>Strategy</ColHead>
              <Dropdown label={tickerFilter === "All" ? "All tickers" : tickerFilter}>
                {(close) => (
                  <div className="flex flex-col">
                    {tickers.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTickerFilter(t);
                          close();
                        }}
                        className={`rounded-lg px-3 py-2 text-left text-[13px] transition hover:bg-surface-alt ${
                          t === tickerFilter ? "font-semibold text-primary" : "text-heading"
                        }`}
                      >
                        {t === "All" ? "All tickers" : t}
                      </button>
                    ))}
                  </div>
                )}
              </Dropdown>
            </div>
            <div>
              <ColHead>Multiplier</ColHead>
              {readOnly ? (
                <div className="h-9" />
              ) : (
                <Dropdown label="Qty">
                  {(close) => (
                    <div className="max-h-64 overflow-y-auto">
                      <div className="px-3 pb-1 pt-1 text-[11px] text-muted">Set for selected</div>
                      {QTY_OPTIONS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => {
                            bulk({ multiplier: q });
                            close();
                          }}
                          className="block w-full rounded-lg px-3 py-1.5 text-left text-[13px] text-heading hover:bg-surface-alt"
                        >
                          {q}×
                        </button>
                      ))}
                    </div>
                  )}
                </Dropdown>
              )}
            </div>
            <div>
              <ColHead>Run on</ColHead>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex h-9 items-center rounded-full border border-border bg-surface-alt/60 p-1 text-[12px] font-semibold">
                  <span className="cursor-not-allowed rounded-full px-3 py-1 text-muted/70" title="Not available for this backtest yet">
                    DTE
                  </span>
                  <span className="rounded-full bg-primary px-3 py-1 text-white">Weekdays</span>
                  <span className="cursor-not-allowed rounded-full px-3 py-1 text-muted/70" title="Not available for this backtest yet">
                    Budget Days
                  </span>
                </div>
                {!readOnly && (
                  <Dropdown label="Set days">
                    {(close) => (
                      <div className="w-[300px] p-1">
                        <div className="pb-2 text-[11px] text-muted">Set for selected</div>
                        <div className="flex gap-1.5 pb-3">
                          {WEEKDAYS.map((w) => (
                            <DayCircle key={w} day={w} on={bulkDays[w]} onClick={() => setBulkDays((d) => ({ ...d, [w]: !d[w] }))} />
                          ))}
                        </div>
                        <div className="flex justify-end gap-2 border-t border-border pt-2">
                          <button type="button" className="nx-btn nx-btn-outline h-8 px-4 text-xs" onClick={close}>
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="nx-btn nx-btn-primary h-8 px-4 text-xs"
                            onClick={() => {
                              bulk({ weekdays: { ...bulkDays } });
                              close();
                            }}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}
                  </Dropdown>
                )}
              </div>
            </div>
            <div>
              <ColHead>Slippage</ColHead>
              <Dropdown label="Set %" align="right">
                {(close) => (
                  <div className="w-[220px] p-1">
                    <div className="pb-2 text-[11px] text-muted">{readOnly ? "Set for all strategies (%)" : "Set for selected (%)"}</div>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={bulkSlip}
                      onChange={(e) => setBulkSlip(e.target.value)}
                      className={`${fieldCls} mb-3 w-full`}
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" className="nx-btn nx-btn-outline h-8 px-4 text-xs" onClick={close}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="nx-btn nx-btn-primary h-8 px-4 text-xs"
                        onClick={() => {
                          bulk({
                            slippage: Math.max(0, Number(bulkSlip) || 0),
                          });
                          close();
                        }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                )}
              </Dropdown>
            </div>
          </div>

          {/* Selection bar */}
          {!readOnly && (
            <div className="mb-2.5 flex items-center justify-between rounded-xl border border-border bg-surface-alt/70 px-4 py-2.5">
              <div className="flex items-center gap-3 text-[13px] font-semibold text-heading">
                <BacktestCheckbox
                  label="Select all strategies"
                  checked={allVisibleChecked}
                  indeterminate={!allVisibleChecked && visible.some((r) => r.checked)}
                  onChange={toggleAllVisible}
                />
                <span>
                  <span className="text-primary">{selectedCount}</span>/{rows.length} selected
                </span>
              </div>
              <button type="button" onClick={deleteSelected} disabled={!selectedCount} className="nx-btn nx-btn-danger h-8 px-4 text-xs">
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5">
                  <path d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9z" />
                </svg>
                Delete Selected
              </button>
            </div>
          )}

          {/* Rows */}
          <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
            {visible.map((r) => (
              <div
                key={r.id}
                draggable={!readOnly}
                onDragStart={(e) => {
                  dragId.current = r.id;
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (readOnly) return;
                  e.preventDefault();
                  if (dragOver !== r.id) setDragOver(r.id);
                }}
                onDragLeave={() => setDragOver((cur) => (cur === r.id ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId.current) moveRow(dragId.current, r.id);
                  dragId.current = null;
                  setDragOver(null);
                }}
                onDragEnd={() => {
                  dragId.current = null;
                  setDragOver(null);
                }}
                className={`${grid} rounded-xl border px-4 py-3 transition ${
                  dragOver === r.id
                    ? "border-primary bg-primary/5"
                    : r.checked
                      ? "border-border bg-card hover:border-primary/40 hover:shadow-[0_10px_22px_-18px_rgba(16,24,40,0.45)]"
                      : "border-border bg-surface-alt/40"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {!readOnly && (
                    <>
                      <span className="cursor-grab select-none text-[15px] leading-none text-muted/70 hover:text-primary" title="Drag to reorder">
                        ⠿
                      </span>
                      <BacktestCheckbox label={r.name} checked={r.checked} onChange={(c) => patch(r.id, { checked: c })} />
                    </>
                  )}
                  <div className="min-w-0">
                    <div className={`truncate text-[13.5px] font-semibold ${r.checked ? "text-heading" : "text-muted"}`} title={r.name}>
                      {r.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">
                      <span className="rounded-md bg-primary/10 px-1.5 py-px font-semibold text-primary">{r.ticker || "—"}</span>
                      <span>•</span>
                      <span>INTRADAY</span>
                    </div>
                  </div>
                </div>
                <div>
                  {readOnly ? (
                    <span className="text-[13px] font-semibold text-heading">{r.multiplier}×</span>
                  ) : (
                    <select
                      value={r.multiplier}
                      disabled={!r.checked}
                      onChange={(e) => patch(r.id, { multiplier: Number(e.target.value) })}
                      className={`${fieldCls} w-[80px]`}
                    >
                      {(QTY_OPTIONS.includes(r.multiplier) ? QTY_OPTIONS : [r.multiplier, ...QTY_OPTIONS]).map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex gap-1.5">
                  {WEEKDAYS.map((w) => (
                    <DayCircle
                      key={w}
                      day={w}
                      on={r.weekdays[w]}
                      disabled={readOnly || !r.checked}
                      onClick={() =>
                        patch(r.id, {
                          weekdays: { ...r.weekdays, [w]: !r.weekdays[w] },
                        })
                      }
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <SlippageInput value={r.slippage} disabled={!r.checked} onCommit={(v) => patch(r.id, { slippage: v })} />
                  <span className="text-[13px] text-muted">%</span>
                </div>
              </div>
            ))}
            {!visible.length && <div className="py-6 text-center text-muted">No strategies.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
