// RankingGuideSheet.tsx
// ─────────────────────
// The "Formula handbook": a sheet that slides in from the right edge (bottom-aligned on phones)
// explaining how finEdge Scanner turns a formula into a ranking. All wording and examples are our
// own and use the metric names the scoring engine accepts (see formula.ts).
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, BookOpen, Calculator, Gauge, Layers, Percent, ShieldCheck, Sigma, X } from "lucide-react";

const Perf = ({ children }: { children: ReactNode }) => <span className="font-semibold text-emerald-600 dark:text-emerald-400">{children}</span>;
const Risk = ({ children }: { children: ReactNode }) => <span className="font-semibold text-amber-600 dark:text-amber-400">{children}</span>;
const Wt = ({ children }: { children: ReactNode }) => <span className="font-semibold text-primary">{children}</span>;
const Key = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-flex min-w-5 items-center justify-center rounded border border-border bg-surface px-1 font-mono text-[11.5px] font-bold text-heading">{children}</span>
);

function Block({ icon: Icon, title, children }: { icon: typeof Gauge; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-lg border border-border bg-surface/60 p-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="font-semibold text-heading">{title}</div>
        <div className="mt-0.5 text-[12.5px] leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

function Recipe({ name, formula, children }: { name: string; formula: ReactNode; children: ReactNode }) {
  return (
    <li className="rounded-lg border border-border p-3">
      <div className="text-[12px] font-bold uppercase tracking-wide text-muted">{name}</div>
      <div className="mt-1.5 rounded-md bg-surface px-2.5 py-1.5 font-mono text-[12.5px] leading-relaxed text-heading">{formula}</div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed">{children}</p>
    </li>
  );
}

export default function RankingGuideSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return createPortal(
    <div className={`fixed inset-0 z-[80] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        className={`absolute inset-0 bg-[rgba(1,19,22,0.45)] backdrop-blur-[2px] transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="formula-handbook-title"
        className={`absolute bottom-0 right-0 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-[0_-20px_50px_-20px_rgba(1,19,22,0.55)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:top-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:rounded-l-2xl ${
          open ? "translate-y-0 sm:translate-x-0" : "translate-y-full sm:translate-x-full sm:translate-y-0"
        }`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-border bg-gradient-to-r from-primary/10 via-transparent to-transparent px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
              <BookOpen className="size-[18px]" aria-hidden="true" />
            </span>
            <div>
              <h2 id="formula-handbook-title" className="font-heading text-[16px] font-bold text-heading">Formula Handbook</h2>
              <p className="text-[12px] text-muted">Build, read and test a ranking formula</p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close handbook"
            className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-surface-alt hover:text-heading"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-[13px] leading-relaxed text-body [scrollbar-width:thin]">
          <section>
            <h3 className="mb-1.5 font-heading text-[14px] font-bold text-heading">The idea in one line</h3>
            <p>
              Your formula turns each stock into a single number. On every rebalance date the scanner works that number out for
              the whole universe, sorts the list from high to low, and the strategy holds the stocks at the top.
            </p>
          </section>

          <section>
            <h3 className="mb-2 font-heading text-[14px] font-bold text-heading">Building blocks</h3>
            <div className="space-y-2">
              <Block icon={Gauge} title="Measures">
                <Perf>Price Return</Perf> is the price change and <Risk>Price Volatility</Risk> is how widely the price swings
                (annualised). Each one is read over a window: 1D–6D (days),
                1W–3W (weeks), 1M–11M (months) or 1Y, for example <Perf>3M Price Return</Perf>.
              </Block>
              <Block icon={Calculator} title="Maths">
                Combine measures with <Key>+</Key><Key>−</Key><Key>×</Key><Key>÷</Key> — type them as + - * /.
              </Block>
              <Block icon={Layers} title="Grouping">
                Use <Key>(</Key><Key>)</Key> to decide what is worked out first. Every opening bracket needs a closing one.
              </Block>
              <Block icon={Percent} title="Weights">
                A percentage such as <Wt>40%</Wt> scales a measure, so you can say how much each part counts.
              </Block>
            </div>
          </section>

          <section>
            <h3 className="mb-2 font-heading text-[14px] font-bold text-heading">Recipes to try</h3>
            <ul className="space-y-2.5">
              <Recipe name="Trend follower" formula={<Perf>3M Price Return</Perf>}>
                The plainest ranking: stocks that gained the most over the last quarter come first.
              </Recipe>
              <Recipe name="Smooth climber" formula={<>(<Perf>1Y Price Return</Perf> <Key>÷</Key> <Risk>1Y Price Volatility</Risk>)</>}>
                Gain per unit of price swing. Two stocks with the same gain are separated by how calmly they got there.
              </Recipe>
              <Recipe
                name="Fresh strength, long-term check"
                formula={<>(<Wt>60%</Wt> <Key>×</Key> <Perf>1M Price Return</Perf>) <Key>+</Key> (<Wt>40%</Wt> <Key>×</Key> <Perf>1Y Price Return</Perf>)</>}
              >
                Leans on the latest month, but a stock still needs a decent year to stay near the top.
              </Recipe>
              <Recipe
                name="The page default"
                formula={<>((<Wt>70%</Wt> <Key>×</Key> <Risk>6M Price Volatility</Risk>) <Key>+</Key> (<Wt>20%</Wt> <Key>×</Key> <Perf>3M Price Return</Perf>) <Key>+</Key> (<Wt>10%</Wt> <Key>×</Key> <Perf>1Y Price Return</Perf>)) <Key>÷</Key> <Risk>3M Price Volatility</Risk></>}
              >
                A three-part blend divided by 3M Price Volatility, so bigger price swings in the last quarter pull a stock’s score down.
              </Recipe>
            </ul>
          </section>

          <section>
            <h3 className="mb-2 flex items-center gap-1.5 font-heading text-[14px] font-bold text-heading">
              <Sigma className="size-4 text-primary" aria-hidden="true" /> Reading the score
            </h3>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>The number has no meaning on its own — what counts is where a stock sits compared with the others.</li>
              <li>On the Score results the number is shown as a percentage of the top stock, so rank 1 is always 100%.</li>
              <li>Measures are calculated from end-of-day closing prices, adjusted for splits and bonuses.</li>
              <li>Weights inside one blend are easiest to compare when they add up to 100%.</li>
            </ul>
          </section>

          <section>
            <h3 className="mb-2 flex items-center gap-1.5 font-heading text-[14px] font-bold text-heading">
              <AlertTriangle className="size-4 text-amber-500" aria-hidden="true" /> Common slips
            </h3>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>A bracket left open, or one closed twice — the counter under the editor shows it.</li>
              <li>Two signs in a row, such as <span className="font-mono">* /</span>, or a sign with nothing after it.</li>
              <li>A half-typed measure name — pick it from the suggestions so the spelling is exact.</li>
              <li>Dividing by a number that can be zero, such as a literal 0.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface/60 p-4">
            <h3 className="mb-1.5 flex items-center gap-1.5 font-heading text-[13.5px] font-bold text-heading">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Please note
            </h3>
            <p className="text-[12.5px]">
              This tool is for research and learning. Rankings and backtests are calculated on past market data; backtest
              results are hypothetical and do not promise future returns. Nothing here is investment advice or a
              recommendation to buy or sell any security — review your choices and consult a registered adviser where needed
              before investing.
            </p>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
