import { useState } from "react";
import { GraphCard } from "./HeroSection";
import { Reveal, SpeedLayer, TextAnim } from "./Common";

const REASONS = [
  {
    title: "Control down to each leg",
    text: "Stop loss, target, trailing, re-entry and momentum triggers, for a single leg or the whole position. You set every one.",
    icon: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z",
  },
  {
    title: "Reports that do not flatter you",
    text: "Drawdown, losing streaks, brokerage and taxes sit right beside returns. Better to meet them here than in your account.",
    icon: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a3 3 0 0 0 4 4M16 6h4a3 3 0 0 1-4 4M12 13v4M8 21h8M9 17h6v4H9z",
  },
  {
    title: "Two markets, one workflow",
    text: "Learn it once. The same build, test and monitor routine works for Indian index options and crypto options.",
    icon: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1zM17 19c0 1.5-2 2-5 2",
  },
];

export default function ChooseSection() {
  // Hovered item becomes the active card and stays active
  const [active, setActive] = useState(0);

  return (
    <section className="why" id="why-us">
      <div className="container why-grid">
        <div className="why-image">
          <SpeedLayer speed={0.8} className="art art-why" />
          <GraphCard label="Workflow" value="Test first" bars={[50, 65, 58, 80, 72, 95]} className="why-graph" />
        </div>
        <div className="why-content">
          <Reveal as="span" anim="rise-up" className="pill-title">
            Why FinEdgeAlgo
          </Reveal>
          <TextAnim text="Made for traders who ask: what if I am wrong?" />
          <ul className="why-list">
            {REASONS.map((r, i) => (
              <Reveal
                key={r.title}
                as="li"
                anim="rise-up"
                delay={300 + i * 200}
                className={active === i ? "active" : ""}
                onMouseEnter={() => setActive(i)}
              >
                <div className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d={r.icon} />
                  </svg>
                </div>
                <div className="why-text">
                  <h3>{r.title}</h3>
                  <p>{r.text}</p>
                </div>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
