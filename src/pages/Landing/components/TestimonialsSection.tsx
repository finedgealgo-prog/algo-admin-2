import { useEffect, useRef } from "react";
import { ArrowButton, Reveal, TextAnim } from "./Common";

type Principle = { title: string; text: string; tag: string };

const PRINCIPLES: Principle[] = [
  { title: "Past results can change", text: "It shows how rules would have behaved on past data. Live markets bring slippage, gaps and liquidity that can change the outcome.", tag: "Backtesting" },
  { title: "Check the biggest fall first", text: "How deep did it fall, and how long did it take to climb back? If you would have quit halfway, the final number was never yours.", tag: "Risk" },
  { title: "Small charges add up", text: "Brokerage, taxes, exchange charges and slippage add up, especially for strategies that trade often. Include them in your tests.", tag: "Charges" },
  { title: "Practise before using real money", text: "Watch your strategy on current market data without real orders. It is the simplest way to catch a wrong setting.", tag: "Forward test" },
  { title: "A rising stock can fall anytime", text: "Stocks that led recently can fall quickly when the trend turns. Decide your rebalance and exit rules in advance.", tag: "Momentum investing" },
  { title: "Never risk more than you can lose", text: "Leverage in options and crypto can magnify losses. Use only money you can afford to lose.", tag: "Position sizing" },
];

// Left column gets the 1st/3rd/5th, right column the rest
const COLUMNS = [PRINCIPLES.filter((_, i) => i % 2 === 0), PRINCIPLES.filter((_, i) => i % 2 === 1)];

const Card = ({ p, hidden }: { p: Principle; hidden?: boolean }) => (
  <figure className="tw-card" aria-hidden={hidden || undefined}>
    <div className="tw-stars">{p.tag}</div>
    <blockquote>{p.text}</blockquote>
    <figcaption>
      <strong>{p.title}</strong>
    </figcaption>
  </figure>
);

export default function TestimonialsSection() {
  const wallRef = useRef<HTMLDivElement>(null);
  const trackRefs = useRef<(HTMLDivElement | null)[]>([]);
  const nudgeRef = useRef<(sign: number) => void>(() => {});

  // Each column drifts on its own (left up, right down) and wraps seamlessly because its
  // cards are rendered twice. Arrows glide both columns one card; dragging moves them
  // directly. Manual input pauses the drift for a moment; hovering pauses it too.
  useEffect(() => {
    const wall = wallRef.current;
    if (!wall) return;
    const horizontal = () => matchMedia("(max-width: 767px)").matches;
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cols = trackRefs.current
      .filter((t): t is HTMLDivElement => !!t)
      .map((track, i) => ({ track, offset: 0, pending: 0, dir: i === 0 ? -1 : 1, loop: i === 0 ? 38 : 44 }));

    const gapOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).gap) || 0;
    // Length of one copy of the cards
    const half = (c: (typeof cols)[number]) =>
      (horizontal() ? c.track.scrollWidth : c.track.scrollHeight) / 2 + gapOf(c.track) / 2;
    const cardStep = () => {
      const card = wall.querySelector<HTMLElement>(".tw-card");
      if (!card) return 0;
      return (horizontal() ? card.offsetWidth : card.offsetHeight) + gapOf(cols[0].track);
    };
    // Start the second column half a loop in so the two show different cards
    if (cols[1]) cols[1].offset = -half(cols[1]) / 2;

    let hovered = false;
    let dragging = false;
    let pausedUntil = 0;
    let last = performance.now();
    let frame = 0;
    const holdAuto = () => {
      pausedUntil = performance.now() + 3500;
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const drifting = !hovered && !dragging && !reduceMotion && now > pausedUntil;
      cols.forEach((c) => {
        const h = half(c);
        if (!h) return;
        if (drifting) c.offset += c.dir * (h / c.loop) * dt;
        const move = c.pending * (1 - Math.exp(-dt * 7));
        c.offset += move;
        c.pending -= move;
        if (Math.abs(c.pending) < 0.1) c.pending = 0;
        // keep offset in (-h, 0] so the duplicate half always fills the view
        c.offset = ((c.offset % h) - h) % h;
        c.track.style.transform = horizontal()
          ? `translate3d(${c.offset}px, 0, 0)`
          : `translate3d(0, ${c.offset}px, 0)`;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    nudgeRef.current = (sign) => {
      holdAuto();
      const stepSize = cardStep();
      cols.forEach((c) => {
        c.pending += sign * stepSize;
      });
    };

    const onEnter = () => {
      hovered = true;
    };
    const onLeave = () => {
      hovered = false;
    };
    let start = 0;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      dragging = true;
      start = horizontal() ? e.clientX : e.clientY;
      wall.classList.add("dragging");
      wall.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const pos = horizontal() ? e.clientX : e.clientY;
      cols.forEach((c) => {
        c.offset += pos - start;
      });
      start = pos;
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      wall.classList.remove("dragging");
      holdAuto();
    };

    wall.addEventListener("mouseenter", onEnter);
    wall.addEventListener("mouseleave", onLeave);
    wall.addEventListener("pointerdown", onDown);
    wall.addEventListener("pointermove", onMove);
    wall.addEventListener("pointerup", onUp);
    wall.addEventListener("pointercancel", onUp);
    return () => {
      cancelAnimationFrame(frame);
      wall.removeEventListener("mouseenter", onEnter);
      wall.removeEventListener("mouseleave", onLeave);
      wall.removeEventListener("pointerdown", onDown);
      wall.removeEventListener("pointermove", onMove);
      wall.removeEventListener("pointerup", onUp);
      wall.removeEventListener("pointercancel", onUp);
    };
  }, []);

  return (
    <section className="testimonials-wall" id="testimonials">
      <div className="container tw-grid">
        <div className="tw-intro">
          <Reveal as="span" anim="rise-up" className="pill-title">
            The honest part
          </Reveal>
          <TextAnim text={"Know the risks\nbefore you trade."} />
          <Reveal as="p" anim="rise-up" delay={300}>
            An algo follows your rules, but it cannot promise profit. Six things to know before your first live trade.
          </Reveal>
          <Reveal anim="rise-up" delay={400} className="tw-rating">
            <strong>2</strong>
            <div>
              <span>tests before real money: backtest, then forward test</span>
            </div>
          </Reveal>
          <ArrowButton href="#contact" label="Create an account" delay={600} />
        </div>
        <Reveal anim="fade-left" delay={200} className="tw-wall-wrap">
          {/* ▲/◀ brings earlier cards back; ▼/▶ shows the next ones */}
          <div className="tw-controls">
            <button aria-label="Show previous tips" onClick={() => nudgeRef.current(1)}>
              <svg viewBox="0 0 24 24">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
            <span className="tw-controls-line" />
            <button aria-label="Show more tips" onClick={() => nudgeRef.current(-1)}>
              <svg viewBox="0 0 24 24">
                <path d="M12 5v14M5 12l7 7 7-7" />
              </svg>
            </button>
          </div>
          <div ref={wallRef} className="tw-wall">
            {COLUMNS.map((col, ci) => (
              <div key={ci} className={`tw-col ${ci === 1 ? "tw-reverse" : ""}`}>
                <div
                  className="tw-track"
                  ref={(el) => {
                    trackRefs.current[ci] = el;
                  }}
                >
                  {col.map((p) => (
                    <Card key={p.title} p={p} />
                  ))}
                  {col.map((p) => (
                    <Card key={`${p.title}-copy`} p={p} hidden />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
