// formula.ts
// ──────────
// Scoring-formula vocabulary and validation for the finEdge Scanner pages (used by FormulaInput and by
// pages that disable Score / Backtest while the formula is invalid).

export const PERIODS = [
  ...[1, 2, 3, 4, 5, 6].map((n) => `${n} Day`),
  ...[1, 2, 3].map((n) => `${n} Week`),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => `${n} Month`),
  "1 Year",
];
// Slope is left out for now: the scoring engine does not calculate it
export const KINDS = ["Performance", "Volatility"] as const;
export type Kind = (typeof KINDS)[number];

/** Every metric the scanner's scoring engine understands, e.g. "3 Month Volatility". */
export const FORMULA_METRICS: string[] = KINDS.flatMap((kind) => PERIODS.map((p) => `${p} ${kind}`));
const METRIC_LOOKUP = new Map(FORMULA_METRICS.map((m) => [m.toLowerCase(), m]));

// On screen a metric reads "6M Price Return"; the scoring engine only knows "6 Month Performance".
// Formulas are stored and sent with the engine names, and converted for display.
export const KIND_LABEL: Record<Kind, string> = { Performance: "Price Return", Volatility: "Price Volatility" };
const UNITS = ["Day", "Week", "Month", "Year"];
const ENGINE_RE = /\b(\d+)\s+(Day|Week|Month|Year)\s+(Performance|Volatility)\b/gi;
const LABEL_RE = /\b(\d+)([DWMY])\s+Price\s+(Return|Volatility)\b/gi;

export const toDisplayFormula = (formula: string) =>
  formula.replace(ENGINE_RE, (_, n: string, unit: string, kind: string) =>
    `${n}${unit[0].toUpperCase()} ${KIND_LABEL[KINDS.find((k) => k.toLowerCase() === kind.toLowerCase())!]}`);

export const toEngineFormula = (formula: string) =>
  formula.replace(LABEL_RE, (_, n: string, unit: string, kind: string) =>
    `${n} ${UNITS.find((u) => u[0] === unit.toUpperCase())} ${KINDS.find((k) => KIND_LABEL[k].toLowerCase() === `price ${kind.toLowerCase()}`)}`);


export const OPERATORS = "+-*/";
export const NUMBER_RE = /^\d+(\.\d+)?%?$/;

type Token = { kind: "open" | "close" | "op" | "term"; text: string };

function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let term = "";
  const flush = () => {
    const t = term.trim();
    if (t) tokens.push({ kind: "term", text: t });
    term = "";
  };
  for (const ch of formula) {
    if (ch === "(" || ch === ")" || OPERATORS.includes(ch)) {
      flush();
      tokens.push({ kind: ch === "(" ? "open" : ch === ")" ? "close" : "op", text: ch });
    } else {
      term += ch;
    }
  }
  flush();
  return tokens;
}

const opName = (op: string) => (op === "/" ? "Division '/'" : op === "*" ? "Multiplication '*'" : op === "+" ? "Addition '+'" : "Subtraction '-'");

/** "" when the formula is valid, otherwise a short, specific message. */
export function validateFormula(formula: string): string {
  if (!formula.trim()) return "Enter a scoring formula.";
  return toDisplayFormula(checkFormula(toEngineFormula(formula)));
}

function checkFormula(formula: string): string {
  const tokens = tokenize(formula);
  let depth = 0;
  let expectOperand = true;
  let prev: Token | null = null;

  for (const tok of tokens) {
    if (tok.kind === "open") {
      if (!expectOperand) return `Missing operator before '(' (after "${prev?.text}").`;
      depth += 1;
      expectOperand = true;
    } else if (tok.kind === "close") {
      if (prev?.kind === "open") return "Empty brackets '()' — put a metric or value inside.";
      if (expectOperand && prev?.kind === "op") return `${opName(prev.text)} needs a value before ')'.`;
      depth -= 1;
      if (depth < 0) return "Extra closing bracket ')' — there is no '(' to close.";
      expectOperand = false;
    } else if (tok.kind === "op") {
      if (expectOperand) {
        const unaryMinus = tok.text === "-" && (prev === null || prev.kind === "open");
        if (!unaryMinus) {
          if (prev?.kind === "op") return `Two operators in a row: '${prev.text} ${tok.text}'.`;
          return `${opName(tok.text)} needs a value before it.`;
        }
      }
      expectOperand = true;
    } else {
      if (!expectOperand) return `Missing operator between "${prev?.text}" and "${tok.text}".`;
      const isNumber = NUMBER_RE.test(tok.text);
      if (!isNumber && !METRIC_LOOKUP.has(tok.text.toLowerCase().replace(/\s+/g, " "))) {
        const lower = tok.text.toLowerCase().replace(/\s+/g, " ");
        const glued = FORMULA_METRICS.find((m) => lower.startsWith(`${m.toLowerCase()} `));
        if (glued) return `Missing operator after "${glued}".`;
        const partial = FORMULA_METRICS.some((m) => [m, toDisplayFormula(m)].some((name) => name.toLowerCase().startsWith(lower)));
        return partial ? `"${tok.text}" is incomplete — pick a metric from the suggestions.` : `Unknown metric "${tok.text}".`;
      }
      if (isNumber && prev?.kind === "op" && prev.text === "/" && Number(tok.text.replace("%", "")) === 0) {
        return "Division by zero.";
      }
      expectOperand = false;
    }
    prev = tok;
  }
  if (expectOperand && prev?.kind === "op") {
    return prev.text === "/" ? "Division '/' is missing the value to divide by." : `Formula cannot end with ${opName(prev.text).toLowerCase()}.`;
  }
  if (depth > 0) return `${depth} bracket${depth > 1 ? "s" : ""} '(' not closed — add ${depth} ')'.`;
  return "";
}

export function bracketDepth(formula: string) {
  let d = 0;
  for (const ch of formula) {
    if (ch === "(") d += 1;
    else if (ch === ")") d -= 1;
  }
  return d;
}

