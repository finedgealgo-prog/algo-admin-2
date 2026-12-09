// FormulaInput.tsx
// ────────────────
// Scoring-formula editor for the finEdge Scanner pages: a textarea with metric autocomplete at the
// caret ("1" → 1 Day / 1 Week / 1 Month / 1 Year … then 10 / 11 …) and a live check of the formula
// (brackets, division, operators, unknown metric names). The same check is exported as
// validateFormula() so a page can disable its Score / Backtest buttons while the formula is invalid.
// Ported from algo-admin's EodScore FormulaInput, extended and moved to the Nexora tokens.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, CornerDownLeft } from "lucide-react";
import { FORMULA_METRICS, KINDS, NUMBER_RE, PERIODS, bracketDepth, validateFormula, type Kind } from "./formula";

const KIND_STYLE: Record<Kind, string> = {
  Performance: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  Volatility: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  Slope: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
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
const HEAD_H = 36;
const GAP = 6;

type Placement = { left: number; top?: number; bottom?: number; maxListH: number; above: boolean };

/** Below the caret when it fits above any fixed bottom bar (e.g. the page's action bar), else above it. */
function placeList(caret: { top: number; bottom: number; left: number }, count: number): Placement {
  const vh = window.innerHeight;
  const bar = document.querySelector<HTMLElement>("[data-fixed-bottom-bar]");
  const floor = bar ? Math.min(vh, bar.getBoundingClientRect().top) : vh;
  const want = Math.min(count, 6) * ROW_H + HEAD_H + 12;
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

function rankSuggestions(query: string): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return [];
  const scored: Array<[number, number, string]> = [];
  FORMULA_METRICS.forEach((m, i) => {
    const lm = m.toLowerCase();
    const firstWord = lm.split(" ")[0];
    let score = -1;
    if (lm === q) score = 0;
    else if (firstWord === q || lm.startsWith(`${q} `)) score = 1;   // "1" → 1 Day / 1 Month … before 10 / 11
    else if (lm.startsWith(q)) score = 2;
    else if (lm.split(" ").some((w) => w.startsWith(q))) score = 3;
    else if (lm.includes(q)) score = 4;
    if (score >= 0) scored.push([score, i, m]);
  });
  // within a score: by period (list order is grouped by kind, so re-order by period then kind)
  return scored
    .sort((a, b) => a[0] - b[0] || PERIODS.indexOf(a[2].replace(/ (Performance|Volatility|Slope)$/, "")) - PERIODS.indexOf(b[2].replace(/ (Performance|Volatility|Slope)$/, "")) || a[1] - b[1])
    .map((s) => s[2]);
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
};

export default function FormulaInput({ value, onChange, placeholder }: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [pos, setPos] = useState<Placement | null>(null);
  const caretRef = useRef(0);
  const pendingCursor = useRef<number | null>(null);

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
    const done = matches.length === 1 && matches[0].toLowerCase() === token.trim().toLowerCase();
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
    const before = value.slice(0, range.start);
    const after = value.slice(range.end);
    const spacer = after && !/^\s|^[)+\-*/]/.test(after) ? " " : "";
    const next = `${before}${metric}${spacer}${after}`;
    onChange(next);
    close();
    pendingCursor.current = range.start + metric.length;
    taRef.current?.focus();
  }

  const kindOf = (m: string) => KINDS.find((k) => m.endsWith(k)) as Kind;

  return (
    <div className="relative" ref={wrapRef}>
      <textarea
        ref={taRef}
        value={value}
        spellCheck={false}
        placeholder={placeholder ?? "e.g. ((70% * 6 Month Volatility) + (30% * 3 Month Performance)) / 3 Month Volatility"}
        aria-invalid={Boolean(error)}
        className={`min-h-[110px] w-full resize-y rounded-lg border bg-surface px-3.5 py-3 font-mono text-[13px] leading-relaxed text-heading outline-none transition placeholder:text-muted focus:ring-4 ${
          error ? "border-red-500/70 focus:border-red-500 focus:ring-red-500/15" : "border-border focus:border-primary focus:ring-primary/15"
        }`}
        onChange={(e) => {
          onChange(e.target.value);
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

      {suggestions.length > 0 && pos ? createPortal(
        <div
          className={`fixed z-[60] flex overflow-hidden rounded-xl border border-border bg-card shadow-[0_18px_40px_-18px_rgba(1,19,22,0.45)] ${pos.above ? "flex-col-reverse" : "flex-col"}`}
          style={{ width: LIST_W, left: pos.left, top: pos.top, bottom: pos.bottom }}
          role="listbox"
        >
          <div className={`flex items-center justify-between bg-surface ${pos.above ? "border-t" : "border-b"} border-border px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted`}>
            <span>{suggestions.length} metric{suggestions.length > 1 ? "s" : ""}</span>
            <span className="inline-flex items-center gap-1 normal-case tracking-normal">
              <CornerDownLeft className="size-3" aria-hidden="true" /> to insert
            </span>
          </div>
          <div ref={listRef} className="overflow-y-auto p-1.5 [scrollbar-width:thin]" style={{ maxHeight: pos.maxListH }}>
            {suggestions.map((m, idx) => {
              const kind = kindOf(m);
              return (
                <div
                  key={m}
                  data-idx={idx}
                  role="option"
                  aria-selected={idx === active}
                  onMouseEnter={() => setActive(idx)}
                  onMouseDown={(e) => { e.preventDefault(); insert(m); }}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm transition ${
                    idx === active ? "bg-primary/10 text-primary" : "text-heading"
                  }`}
                >
                  <span className="truncate font-medium">{m.replace(` ${kind}`, "")} <span className="text-muted">{kind}</span></span>
                  <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${KIND_STYLE[kind]}`}>{kind}</span>
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        {error ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400" role="alert">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> {error}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> Formula is valid
          </span>
        )}
        <span className={`rounded-full border px-2.5 py-0.5 font-mono ${depth === 0 ? "border-border text-muted" : "border-red-500/40 text-red-600 dark:text-red-400"}`}>
          {depth === 0 ? "( ) balanced" : depth > 0 ? `${depth} '(' open` : `${-depth} extra ')'`}
        </span>
      </div>
    </div>
  );
}
