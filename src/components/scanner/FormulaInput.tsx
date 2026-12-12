// FormulaInput.tsx
// ────────────────
// Scoring-formula editor for the finEdge Scanner pages: a textarea with metric autocomplete at the
// caret ("1" → 1 Day / 1 Week / 1 Month / 1 Year … then 10 / 11 …) and a live check of the formula
// (brackets, division, operators, unknown metric names). The same check is exported as
// validateFormula() so a page can disable its Score / Backtest buttons while the formula is invalid.
// Ported from algo-admin's EodScore FormulaInput, extended and moved to the Nexora tokens.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle, ArrowRight, BookOpen, CheckCircle2, FileText, Info, Lightbulb, ListChecks, RotateCcw, Zap,
} from "lucide-react";
import Select from "../form/Select";
import { Modal } from "../ui/modal";
import { FORMULA_METRICS, KINDS, KIND_LABEL, NUMBER_RE, PERIODS, bracketDepth, toDisplayFormula, toEngineFormula, validateFormula, type Kind } from "./formula";
import RankingGuideSheet from "./RankingGuideSheet";
import { useAuth } from "../../context/AuthContext";

const EXAMPLES = [
  { title: "Trend follower", formula: "3 Month Performance", note: "Biggest gainers of the last quarter rank first." },
  { title: "Smooth climber", formula: "(1 Year Performance / 1 Year Volatility)", note: "Gain per unit of price swing — calmer climbs score higher." },
  { title: "Fresh strength, long-term check", formula: "(60% * 1 Month Performance) + (40% * 1 Year Performance)", note: "Leans on the latest month while still asking for a decent year." },
];
const INSERT_KEYS: Array<{ label: string; text: string; title: string }> = [
  { label: "+", text: " + ", title: "Add" },
  { label: "−", text: " - ", title: "Subtract" },
  { label: "×", text: " * ", title: "Multiply" },
  { label: "÷", text: " / ", title: "Divide" },
  { label: "(", text: "(", title: "Open bracket" },
  { label: ")", text: ")", title: "Close bracket" },
  { label: "%", text: "%", title: "Percent (for weights)" },
];

// strategies (name + formula) a user chose to keep, in this browser — stored per logged-in user, so
// another login on the same browser never sees them
const LEGACY_KEY = "scanner.savedFormulas"; // before per-user storage: moved to the admin's list once
const savedKey = (userId: string) => `scanner.savedFormulas.${userId}`;
// name is missing on formulas saved before strategies had names
type SavedFormula = { name?: string; formula: string; at: string };
const parse = (raw: string | null): SavedFormula[] => {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.formula === "string") : [];
  } catch {
    return [];
  }
};
const readSaved = (userId: string, isAdmin: boolean): SavedFormula[] => {
  if (!userId) return [];
  const mine = parse(localStorage.getItem(savedKey(userId)));
  const legacy = localStorage.getItem(LEGACY_KEY);
  if (legacy && isAdmin) {
    const merged = [...mine, ...parse(legacy).filter((x) => !mine.some((m) => m.formula === x.formula))].slice(0, 20);
    localStorage.setItem(savedKey(userId), JSON.stringify(merged));
    localStorage.removeItem(LEGACY_KEY);
    return merged;
  }
  return mine;
};

/** Viewport position of the caret inside the textarea (mirror-div technique). */
function caretPosition(ta: HTMLTextAreaElement, pos: number) {
  const cs = window.getComputedStyle(ta);
  const taRect = ta.getBoundingClientRect();
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed", top: `${taRect.top}px`, left: `${taRect.left}px`, width: `${taRect.width}px`,
    height: `${taRect.height}px`, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word",
    visibility: "hidden", pointerEvents: "none", fontFamily: cs.fontFamily, fontSize: cs.fontSize,
    fontWeight: cs.fontWeight, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing,
    paddingTop: cs.paddingTop, paddingRight: cs.paddingRight, paddingBottom: cs.paddingBottom, paddingLeft: cs.paddingLeft,
    borderTopWidth: cs.borderTopWidth, borderRightWidth: cs.borderRightWidth,
    borderBottomWidth: cs.borderBottomWidth, borderLeftWidth: cs.borderLeftWidth, boxSizing: cs.boxSizing,
  });
  document.body.appendChild(mirror);
  mirror.textContent = ta.value.slice(0, pos);
  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.appendChild(marker);
  mirror.scrollTop = ta.scrollTop;
  const r = marker.getBoundingClientRect();
  document.body.removeChild(mirror);
  return { top: r.top, bottom: r.bottom, left: r.left };
}

const LIST_W = 300;
const ROW_H = 38;
const HEAD_H = 36; // key hints under the list
const GAP = 6;

type Placement = { left: number; top?: number; bottom?: number; maxListH: number; above: boolean };

/** Below the caret when it fits above any fixed bottom bar (e.g. the page's action bar), else above it. */
function placeList(caret: { top: number; bottom: number; left: number }, count: number): Placement {
  const vh = window.innerHeight;
  const bar = document.querySelector<HTMLElement>("[data-fixed-bottom-bar]");
  const floor = bar ? Math.min(vh, bar.getBoundingClientRect().top) : vh;
  const want = Math.min(count, 6) * ROW_H + HEAD_H * 2 + 12;
  const below = floor - caret.bottom - GAP - 8;
  const aboveSpace = caret.top - GAP - 8;
  const above = below < want && aboveSpace > below;
  const room = above ? aboveSpace : below;
  const left = Math.min(Math.max(8, caret.left), window.innerWidth - LIST_W - 8);
  const maxListH = Math.max(ROW_H * 2, Math.min(240, room - HEAD_H - 12));
  return above
    ? { left, bottom: vh - caret.top + GAP, maxListH, above }
    : { left, top: caret.bottom + GAP, maxListH, above };
}

const kindOf = (m: string) => KINDS.find((k) => m.endsWith(k)) as Kind;

/** Matching metrics (engine names), best first within each group: Price Return, then Price Volatility. */
function rankSuggestions(query: string): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return [];
  const scored: Array<[number, number, string]> = [];
  FORMULA_METRICS.forEach((m, i) => {
    // both the shown name ("6M Price Return") and the long one ("6 Month Performance") can be typed
    const score = Math.min(...[m, toDisplayFormula(m)].map((name) => {
      const lm = name.toLowerCase();
      if (lm === q) return 0;
      if (lm.startsWith(`${q} `)) return 1;   // "1" → 1 Day / 1 Month … before 10 / 11
      if (lm.startsWith(q)) return 2;
      if (lm.split(" ").some((w) => w.startsWith(q))) return 3;
      return lm.includes(q) ? 4 : Infinity;
    }));
    if (score < Infinity) scored.push([score, i, m]);
  });
  // within a score: by period (list order is grouped by kind, so re-order by period then kind)
  return scored
    .sort((a, b) => KINDS.indexOf(kindOf(a[2])) - KINDS.indexOf(kindOf(b[2])) || a[0] - b[0] || PERIODS.indexOf(a[2].replace(/ (Performance|Volatility)$/, "")) - PERIODS.indexOf(b[2].replace(/ (Performance|Volatility)$/, "")) || a[1] - b[1])
    .map((s) => s[2]);
}

/** The part of `label` that matches what was typed, in a different colour. */
function Highlight({ label, query }: { label: string; query: string }) {
  const at = query ? label.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, at)}
      <span className="font-bold text-emerald-600 dark:text-emerald-400">{label.slice(at, at + query.length)}</span>
      {label.slice(at + query.length)}
    </>
  );
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
};

export default function FormulaInput({ value, onChange, placeholder }: Props) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [saved, setSaved] = useState<SavedFormula[]>(() => readSaved(userId, !!user?.is_admin));
  useEffect(() => { setSaved(readSaved(userId, !!user?.is_admin)); }, [userId, user?.is_admin]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [pos, setPos] = useState<Placement | null>(null);
  const caretRef = useRef(0);
  const pendingCursor = useRef<number | null>(null);

  // `value` keeps the engine names; the editor shows and edits the short ones
  const text = toDisplayFormula(value);
  const emit = (next: string) => onChange(toEngineFormula(next));
  const error = useMemo(() => validateFormula(value), [value]);
  const depth = useMemo(() => bracketDepth(value), [value]);

  useEffect(() => {
    if (pendingCursor.current !== null && taRef.current) {
      taRef.current.setSelectionRange(pendingCursor.current, pendingCursor.current);
      pendingCursor.current = null;
    }
  });

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const reposition = useCallback(() => {
    if (taRef.current) setPos(placeList(caretPosition(taRef.current, caretRef.current), suggestions.length));
  }, [suggestions.length]);

  useEffect(() => {
    if (!suggestions.length) return;
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [suggestions.length, reposition]);

  const close = () => {
    setSuggestions([]);
    setPos(null);
  };

  function refresh(text: string, caret: number) {
    let start = caret;
    while (start > 0 && !"+-*/()".includes(text[start - 1])) start -= 1;
    while (start < caret && text[start] === " ") start += 1;
    const token = text.slice(start, caret);
    const matches = NUMBER_RE.test(token.trim()) && !/^\d+$/.test(token.trim()) ? [] : rankSuggestions(token);
    // nothing to suggest once the token already is a complete metric
    const done = matches.length === 1 && [matches[0], toDisplayFormula(matches[0])].some((n) => n.toLowerCase() === token.trim().toLowerCase());
    setSuggestions(done ? [] : matches);
    setActive(0);
    setRange({ start, end: caret });
    caretRef.current = caret;
    if (matches.length && !done && taRef.current) {
      setPos(placeList(caretPosition(taRef.current, caret), matches.length));
    } else {
      setPos(null);
    }
  }

  function insert(metric: string) {
    const label = toDisplayFormula(metric);
    const before = text.slice(0, range.start);
    const after = text.slice(range.end);
    const spacer = after && !/^\s|^[)+\-*/]/.test(after) ? " " : "";
    emit(`${before}${label}${spacer}${after}`);
    close();
    pendingCursor.current = range.start + label.length;
    taRef.current?.focus();
  }

  /** insert an operator / bracket at the caret (replacing any selection) */
  function insertAtCaret(text: string) {
    const ta = taRef.current;
    const start = ta?.selectionStart ?? text.length;
    const end = ta?.selectionEnd ?? text.length;
    let piece = text;
    // no doubled spaces around operators
    if (piece.startsWith(" ") && /\s$/.test(text.slice(0, start))) piece = piece.trimStart();
    if (piece.endsWith(" ") && /^\s/.test(text.slice(end))) piece = piece.trimEnd();
    emit(`${text.slice(0, start)}${piece}${text.slice(end)}`);
    close();
    pendingCursor.current = start + piece.length;
    ta?.focus();
  }

  const savedEntry = saved.find((x) => x.formula === value.trim());
  // saving an already saved formula renames it, so its own name is not "taken"
  const nameTaken = saved.some((x) => x.formula !== value.trim() && x.name?.toLowerCase() === saveName.trim().toLowerCase());
  const canSave = Boolean(saveName.trim()) && !nameTaken && !error;

  const openSave = () => {
    close();
    setSaveName(savedEntry?.name ?? "");
    setSaveOpen(true);
  };

  const saveStrategy = () => {
    if (!canSave) return;
    const entry = { name: saveName.trim(), formula: value.trim(), at: new Date().toISOString() };
    const list = [entry, ...saved.filter((x) => x.formula !== entry.formula)].slice(0, 20);
    if (userId) localStorage.setItem(savedKey(userId), JSON.stringify(list));
    setSaved(list);
    setSaveOpen(false);
  };

  const kbd = "inline-flex min-w-6 items-center justify-center rounded border border-border bg-card px-1 font-mono text-[11.5px] font-bold text-heading";

  return (
    <div className="relative space-y-4" ref={wrapRef}>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {/* header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <ListChecks className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="font-heading text-[14px] font-bold text-heading">Write your formula</span>
            <span className="hidden truncate text-[12.5px] text-muted sm:inline">Type a number or name to pick a measure, e.g. “6” → 6M Price Return.</span>
          </div>
          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            aria-expanded={guideOpen}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold transition ${
              guideOpen ? "border-primary bg-primary text-white" : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            }`}
          >
            <BookOpen className="size-4" aria-hidden="true" /> Syntax guide
          </button>
        </div>

        {/* editor with fx gutter */}
        <div className="px-4 pb-1 pt-4">
          <textarea
            ref={taRef}
            value={text}
            spellCheck={false}
            placeholder={placeholder ?? "e.g. ((70% * 6M Price Volatility) + (30% * 3M Price Return)) / 3M Price Volatility"}
            aria-invalid={Boolean(error)}
            aria-label="Scoring formula"
            className={`min-h-[110px] w-full resize-y rounded-lg border bg-card px-4 py-3 font-body text-[14.5px] leading-relaxed text-heading outline-none transition placeholder:text-muted focus:ring-4 ${
              error ? "border-red-500/50 focus:border-red-500 focus:ring-red-500/15" : "border-border hover:border-primary/50 focus:border-primary focus:ring-primary/15"
            }`}
            onChange={(e) => {
              emit(e.target.value);
              refresh(e.target.value, e.target.selectionStart ?? e.target.value.length);
            }}
            onKeyDown={(e) => {
              if (!suggestions.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, suggestions.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
              else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insert(suggestions[active]); }
              else if (e.key === "Escape") { e.preventDefault(); close(); }
            }}
            onClick={(e) => refresh(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
            onBlur={() => window.setTimeout(close, 150)}
          />
        </div>

        {/* insert keys + status */}
        <div className="space-y-3 p-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface/60 px-2 py-1.5">
            <span className="mr-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">Insert</span>
            {INSERT_KEYS.map((k, i) => (
              <span key={k.label} className="contents">
                {i === 4 ? <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" /> : null}
                <button
                  type="button"
                  title={k.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertAtCaret(k.text)}
                  className="inline-flex size-7 items-center justify-center rounded-md font-mono text-[14px] font-bold text-heading transition hover:bg-primary/10 hover:text-primary"
                >
                  {k.label}
                </button>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className={`flex min-h-10 flex-1 items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium ${
                !value.trim()
                  ? "border-border bg-surface/60 text-muted"
                  : error
                    ? "border-red-500/30 bg-red-500/[0.06] text-red-600 dark:text-red-400"
                    : "border-emerald-500/30 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-400"
              }`}
              role={error && value.trim() ? "alert" : undefined}
            >
              {!value.trim() ? (
                <><Lightbulb className="size-4 shrink-0" aria-hidden="true" /> Pick a measure, then combine with + − × ÷ and weights like 70%.</>
              ) : error ? (
                <><AlertCircle className="size-4 shrink-0" aria-hidden="true" /> {error}</>
              ) : (
                <><CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> Formula is valid — ready to Score or Run Backtest.</>
              )}
              <span className={`ml-auto shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] ${depth === 0 ? "border-border text-muted" : "border-red-500/40 text-red-600 dark:text-red-400"}`}>
                {depth === 0 ? "( ) balanced" : depth > 0 ? `${depth} '(' open` : `${-depth} extra ')'`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => { onChange(""); close(); taRef.current?.focus(); }}
              disabled={!value}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-4 text-[13px] font-semibold text-heading transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="size-4" aria-hidden="true" /> Clear
            </button>
          </div>
        </div>
      </div>

      {/* syntax guide */}
      {guideOpen ? (
        <div className="nx-fade-up grid gap-6 rounded-xl border border-primary/20 bg-primary/[0.04] p-5 lg:grid-cols-2">
          <div className="flex flex-col">
            <h4 className="font-heading text-[14px] font-bold text-heading">How a formula works</h4>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-body">
              The formula gives every stock one number. At each rebalance the list is sorted high to low and the strategy keeps
              the stocks at the top.
            </p>
            <ul className="mt-3 space-y-2 text-[12.5px] text-body">
              <li><b className="text-heading">Measures</b> — price change (Price Return) or price swing (Price Volatility) over a window from 1 Day to 1 Year.</li>
              <li className="flex flex-wrap items-center gap-1"><b className="text-heading">Maths</b> — combine them with <span className={kbd}>+</span><span className={kbd}>−</span><span className={kbd}>×</span><span className={kbd}>÷</span>.</li>
              <li className="flex flex-wrap items-center gap-1"><b className="text-heading">Grouping</b> — <span className={kbd}>(</span><span className={kbd}>)</span> set what is worked out first; each one opened must be closed.</li>
              <li className="flex flex-wrap items-center gap-1"><b className="text-heading">Weights</b> — a percentage like <span className={kbd}>40%</span> sets how much a part counts.</li>
            </ul>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="mt-auto inline-flex items-center gap-1.5 self-start pt-5 text-[13px] font-semibold text-primary hover:underline"
            >
              <FileText className="size-4" aria-hidden="true" /> Open the formula handbook
            </button>
          </div>
          <div>
            <h4 className="font-heading text-[14px] font-bold text-heading">Try a ready-made formula</h4>
            <div className="mt-3 space-y-3.5">
              {EXAMPLES.map((ex) => (
                <div key={ex.title}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-heading">{ex.title}</span>
                    <button
                      type="button"
                      onClick={() => { onChange(ex.formula); close(); taRef.current?.focus(); }}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/40 bg-card px-2.5 text-[12px] font-semibold text-primary transition hover:bg-primary hover:text-white"
                    >
                      Use this <ArrowRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="rounded-md border border-border bg-card px-2.5 py-1.5 font-body text-[12.5px] font-semibold text-heading">{toDisplayFormula(ex.formula)}</div>
                  <p className="mt-1 text-[12px] text-muted">{ex.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* save / load */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-heading">
            Save this formula
            <span title="Kept in this browser so you can load it again from Previous strategies"><Info className="size-3.5 text-muted" aria-hidden="true" /></span>
          </div>
          <label className={`inline-flex items-center gap-2.5 text-[13px] ${error ? "cursor-not-allowed text-muted" : "cursor-pointer text-body"}`}>
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={Boolean(savedEntry?.name) || saveOpen}
              disabled={Boolean(error)}
              onChange={openSave}
            />
            {error ? "Fix the formula to save it" : savedEntry?.name ? `Saved as “${savedEntry.name}” — click to rename` : "Save this formula"}
          </label>
        </div>
        <div>
          <div className="mb-1.5 text-[13px] font-semibold text-heading">Previous strategies</div>
          <Select
            className="h-10! min-h-10 rounded-lg! px-3! text-sm shadow-none!"
            menuClassName="p-1.5"
            optionClassName="rounded-lg py-2"
            selectedOptionClassName="rounded-lg py-2"
            options={saved.map((x) => ({ value: x.formula, label: x.name || toDisplayFormula(x.formula) }))}
            value={savedEntry?.formula ?? ""}
            onChange={(v) => { if (v) { onChange(v); close(); } }}
            placeholder={saved.length ? "Select a saved strategy" : "No saved strategies yet"}
          />
        </div>
      </div>

      <Modal isOpen={saveOpen} onClose={() => setSaveOpen(false)} className="m-4 w-full max-w-[460px] overflow-hidden p-0">
        <div className="border-b border-border bg-surface px-5 py-4">
          <h4 className="m-0 text-base font-bold text-heading">Add Strategy</h4>
        </div>
        <div className="bg-card px-5 py-5">
          <p className="mb-4 break-words rounded-lg border border-border bg-surface/60 px-3 py-2 font-body text-[12.5px] font-semibold text-heading">{text.trim()}</p>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-heading">Strategy Name<span className="ml-0.5 text-red-500">*</span></span>
            <input
              type="text"
              autoFocus
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveStrategy(); } }}
              placeholder="Enter strategy name"
              className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none transition placeholder:text-muted hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </label>
          {nameTaken ? <p role="alert" className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">This name is already used. Enter a different name.</p> : null}
          <div className="mt-5 flex justify-end gap-3">
            <button type="button" onClick={() => setSaveOpen(false)} className="inline-flex h-10 min-w-[82px] items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary">
              Cancel
            </button>
            <button type="button" onClick={saveStrategy} disabled={!canSave} className="inline-flex h-10 min-w-[100px] items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">
              Save
            </button>
          </div>
        </div>
      </Modal>

      <RankingGuideSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
      {suggestions.length > 0 && pos ? createPortal(
        <div
          className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_18px_40px_-18px_rgba(1,19,22,0.45)]"
          style={{ width: LIST_W, left: pos.left, top: pos.top, bottom: pos.bottom }}
        >
          <div ref={listRef} role="listbox" className="overflow-y-auto [scrollbar-width:thin]" style={{ maxHeight: pos.maxListH }}>
            {suggestions.map((m, idx) => {
              const kind = kindOf(m);
              return (
                <div key={m}>
                  {idx === 0 || kindOf(suggestions[idx - 1]) !== kind ? (
                    <div className={`flex items-center gap-2 px-3 pb-1.5 pt-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-muted ${idx ? "border-t border-border" : ""}`} aria-hidden="true">
                      <Zap className="size-3 fill-current text-emerald-500" />
                      {KIND_LABEL[kind]}
                    </div>
                  ) : null}
                  <div
                    data-idx={idx}
                    role="option"
                    aria-selected={idx === active}
                    onMouseEnter={() => setActive(idx)}
                    onMouseDown={(e) => { e.preventDefault(); insert(m); }}
                    className={`cursor-pointer px-3 py-2 text-sm font-medium text-heading transition ${idx === active ? "bg-emerald-500/12" : ""}`}
                  >
                    <Highlight label={toDisplayFormula(m)} query={text.slice(range.start, range.end).trim()} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 border-t border-border bg-surface px-3 py-2 text-[11.5px] text-muted">
            <span className={kbd}>↑</span><span className={kbd}>↓</span> move
            <span className={`${kbd} ml-2`}>Enter</span> pick
            <span className={`${kbd} ml-2`}>Esc</span> close
          </div>
        </div>,
        document.body,
      ) : null}

    </div>
  );
}
