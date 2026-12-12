import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useMediaQuery } from "../hooks";
import { useLanding } from "../LandingContext";
import { Reveal, ScrollFill } from "./Common";

const SERVICES: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "Strategy Builder",
    text: "Say exactly what you mean: which strike, what time, how much loss is too much, and when to try again. No code, just choices.",
    icon: <path d="M3 3v18h18M7 15l4-4 3 3 6-6" />,
  },
  {
    title: "Backtest Engine",
    text: "Send your strategy back in time. See the good months, the ugly weeks, the deepest fall and what charges quietly took away.",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </>
    ),
  },
  {
    title: "Momentum Investing",
    text: "Let price strength build the shortlist. Score stocks with your own formula, rebalance on schedule and compare with an index.",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v10M9 9.5c0-1.4 1.3-2 3-2s3 .8 3 2-1.3 1.8-3 2.3-3 1-3 2.4 1.3 2.3 3 2.3 3-.8 3-2" />
      </>
    ),
  },
  {
    title: "Algo Execution",
    text: "Your entry, stop loss, trailing and exit rules, carried out by software on NSE and crypto options, in your own account.",
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.8 3.5 6" />
      </>
    ),
  },
];

// Tilt and vertical nudge of each card while stacked
const ROTATIONS = [-8, -5, -3, -10];
const LIFTS = [20, -10, 5, 25];

type Offset = { sx: number; sy: number };

export default function ServicesSection() {
  const { ready } = useLanding();
  // One-column layout on phones: cards just fade up instead of stacking
  const narrow = useMediaQuery("(max-width: 767px)");
  const gridRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const [offsets, setOffsets] = useState<Offset[]>([]);
  const [spread, setSpread] = useState(false);
  // Last hovered card stays highlighted
  const [active, setActive] = useState<number | null>(null);

  // Pull each card ~55% of the way toward the grid centre so they overlap.
  // offsetLeft/offsetTop ignore transforms, so this works stacked or spread.
  useEffect(() => {
    if (narrow) return;
    const place = () => {
      const grid = gridRef.current;
      if (!grid) return;
      const gx = grid.offsetLeft + grid.offsetWidth / 2;
      const gy = grid.offsetTop + grid.offsetHeight / 2;
      setOffsets(
        cardRefs.current.map((c, i) =>
          c
            ? {
                sx: (gx - (c.offsetLeft + c.offsetWidth / 2)) * 0.55,
                sy: (gy - (c.offsetTop + c.offsetHeight / 2)) * 0.55 + LIFTS[i],
              }
            : { sx: 0, sy: 0 },
        ),
      );
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [narrow]);

  // Spread when the grid crosses the middle of the viewport; re-stack once the section has left the screen
  useEffect(() => {
    const grid = gridRef.current;
    const section = grid?.closest("section");
    if (narrow || !ready || !grid || !section) return;
    const centre = new IntersectionObserver(([e]) => e.isIntersecting && setSpread(true), {
      rootMargin: "-50% 0px -50% 0px",
    });
    const leave = new IntersectionObserver(([e]) => !e.isIntersecting && setSpread(false), { threshold: 0 });
    centre.observe(grid);
    leave.observe(section);
    return () => {
      centre.disconnect();
      leave.disconnect();
    };
  }, [narrow, ready]);

  const stacked = !narrow && offsets.length > 0;

  return (
    <section className="section services" id="services">
      <div className="container">
        <div className="section-head center">
          <Reveal as="span" className="eyebrow">
            Your Trading Toolkit
          </Reveal>
          <ScrollFill text="Everything You Need To Test And Automate Your Strategy" />
        </div>
        <div ref={gridRef} className={`grid-4 service-stack ${stacked ? "stacked" : ""} ${spread ? "spread" : ""}`}>
          {SERVICES.map((s, i) => {
            const style = stacked
              ? ({ "--sx": `${offsets[i].sx}px`, "--sy": `${offsets[i].sy}px`, "--rot": `${ROTATIONS[i]}deg` } as CSSProperties)
              : undefined;
            const content = (
              <>
                <div className="s-icon">
                  <svg viewBox="0 0 24 24">{s.icon}</svg>
                </div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                <a href="#projects" className="link-arrow">
                  How it works <span>→</span>
                </a>
                <span className="card-num">{String(i + 1).padStart(2, "0")}</span>
              </>
            );
            const common = {
              className: `service-card ${active === i ? "active" : ""}`,
              onMouseEnter: () => setActive(i),
            };
            return narrow ? (
              <Reveal key={i} as="article" delay={i * 150} {...common}>
                {content}
              </Reveal>
            ) : (
              <article
                key={i}
                ref={(el) => {
                  cardRefs.current[i] = el;
                }}
                style={style}
                {...common}
              >
                {content}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
