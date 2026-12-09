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
export const KINDS = ["Performance", "Volatility", "Slope"] as const;
export type Kind = (typeof KINDS)[number];

/** Every metric the scanner's scoring engine understands, e.g. "3 Month Volatility". */
export const FORMULA_METRICS: string[] = KINDS.flatMap((kind) => PERIODS.map((p) => `${p} ${kind}`));
const METRIC_LOOKUP = new Map(FORMULA_METRICS.map((m) => [m.toLowerCase(), m]));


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
        const partial = FORMULA_METRICS.some((m) => m.toLowerCase().startsWith(tok.text.toLowerCase()));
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

