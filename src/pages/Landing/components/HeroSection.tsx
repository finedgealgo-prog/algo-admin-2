import type { CSSProperties } from "react";
import { ArrowButton, Reveal, TextAnim } from "./Common";

/** Small bar-chart card used in the hero and the "why choose us" image. */
export function GraphCard({ label, value, bars, className }: { label: string; value: string; bars: number[]; className: string }) {
  return (
    <div className={`graph-card ${className}`}>
      <div className="graph-head">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="graph-bars">
        {bars.map((h, i) => (
          <i key={i} style={{ "--h": `${h}%` } as CSSProperties} />
        ))}
      </div>
    </div>
  );
}

export default function HeroSection() {
  return (
    <section className="hero-stage" id="home">
      <svg className="hero-stage-lines" viewBox="0 0 700 500" aria-hidden="true">
        <path d="M700 40 C 560 60, 520 180, 400 200 S 220 300, 120 480" />
        <path d="M700 90 C 580 110, 560 230, 440 250 S 270 350, 180 500" />
        <path d="M700 140 C 600 160, 600 280, 480 300 S 320 400, 240 520" />
      </svg>
      <div className="container hero-stage-grid">
        <div className="hero-stage-left">
          <div className="hero-stage-content">
            <TextAnim as="h1" text="Trade Your Rules, Not Your Mood." />
            <Reveal as="p" anim="rise-up" delay={300}>
              Algo trading for the Indian market and crypto. Write your strategy once, put it on trial against
              historical data, rehearse it without real orders, and let software execute it exactly the way you planned.
            </Reveal>
            <div className="hero-stage-btns">
              <ArrowButton href="#contact" label="Test your first idea" delay={500} />
              <Reveal as="h4" anim="rise-up" delay={500} className="hero-stage-phone">
                <a href="#projects">See the 3-step path →</a>
              </Reveal>
            </div>
          </div>
          <Reveal anim="rise-up" delay={700} className="hero-stage-rating">
            <p>
              <strong>No tips. No promised returns.</strong> Just tools to test your own thinking. Trading involves risk
              of loss.
            </p>
          </Reveal>
        </div>
        <div className="hero-stage-visual">
          <div className="hero-stage-image">
            <div className="art art-hero" />
          </div>
          <GraphCard label="Markets covered" value="NSE + Crypto" bars={[35, 55, 45, 70, 60, 90]} className="hero-stage-graph drift-y" />
          <svg className="hero-stage-vec drift-x" viewBox="0 0 90 60" aria-hidden="true">
            <path d="M4 40 C 18 10, 30 10, 38 30 S 58 52, 70 20 L 86 6 M74 6 h12 v12" />
          </svg>
        </div>
      </div>
    </section>
  );
}
