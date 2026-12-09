import type { CSSProperties } from "react";
import { useLanding } from "../LandingContext";
import { ArrowButton, Avatars, Reveal, TextAnim } from "./Common";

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
  const { openVideo } = useLanding();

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
            <TextAnim as="h1" text="Empowering Businesses To Grow With Smart Strategy." />
            <Reveal as="p" anim="rise-up" delay={300}>
              We give companies the data-driven strategy, design and technology they need to spot openings early, cut
              risk and build growth that lasts.
            </Reveal>
            <div className="hero-stage-btns">
              <ArrowButton href="#contact" label="Get started" delay={500} />
              <Reveal as="h4" anim="rise-up" delay={500} className="hero-stage-phone">
                <svg viewBox="0 0 24 24">
                  <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
                </svg>
                <a href="tel:+919876543210">+91 98765 43210</a>
              </Reveal>
            </div>
          </div>
          <Reveal anim="rise-up" delay={700} className="hero-stage-rating">
            <Avatars />
            <div>
              <div className="stars">★★★★★</div>
              <p>
                <strong>4.9/5</strong> from 2,000+ reviews
              </p>
            </div>
          </Reveal>
        </div>
        <div className="hero-stage-visual">
          <div className="hero-stage-image">
            <div className="art art-hero" />
          </div>
          <GraphCard label="Revenue growth" value="+38%" bars={[35, 55, 45, 70, 60, 90]} className="hero-stage-graph drift-y" />
          <svg className="hero-stage-vec drift-x" viewBox="0 0 90 60" aria-hidden="true">
            <path d="M4 40 C 18 10, 30 10, 38 30 S 58 52, 70 20 L 86 6 M74 6 h12 v12" />
          </svg>
          <div className="play-badge">
            <svg className="orbit-label" viewBox="0 0 160 160" aria-hidden="true">
              <defs>
                <path id="vcPath" d="M80,80 m-62,0 a62,62 0 1,1 124,0 a62,62 0 1,1 -124,0" />
              </defs>
              <text>
                <textPath href="#vcPath">WATCH OUR STORY • WATCH OUR STORY • </textPath>
              </text>
            </svg>
            {/* Put a video embed URL here to play it in the popup */}
            <button className="play-btn pulse-rings" aria-label="Play video" onClick={() => openVideo("")}>
              <svg viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
