import { useState } from "react";
import { GraphCard } from "./HeroSection";
import { Reveal, SpeedLayer, TextAnim } from "./Common";

const REASONS = [
  {
    title: "Innovative solutions",
    text: "Fresh ideas backed by research, shaped into practical plans that move your business forward quickly.",
    icon: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z",
  },
  {
    title: "Winning expertise",
    text: "Senior consultants with years of hands-on experience across industries, focused on measurable results.",
    icon: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a3 3 0 0 0 4 4M16 6h4a3 3 0 0 1-4 4M12 13v4M8 21h8M9 17h6v4H9z",
  },
  {
    title: "Dedicated support",
    text: "Our team is always available to answer questions and solve problems fast, so you never lose momentum.",
    icon: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1zM17 19c0 1.5-2 2-5 2",
  },
];

export default function ChooseSection() {
  // Hovered item becomes the active card and stays active
  const [active, setActive] = useState(0);

  return (
    <section className="choose" id="why-us">
      <div className="container choose-grid">
        <div className="choose-image">
          <SpeedLayer speed={0.8} className="art art-choose" />
          <GraphCard label="Client retention" value="96%" bars={[50, 65, 58, 80, 72, 95]} className="choose-graph" />
        </div>
        <div className="choose-content">
          <Reveal as="span" anim="wow-up" className="pill-title">
            Reasons to choose us
          </Reveal>
          <TextAnim text="Trusted solutions for your business growth." />
          <ul className="choose-list">
            {REASONS.map((r, i) => (
              <Reveal
                key={r.title}
                as="li"
                anim="wow-up"
                delay={300 + i * 200}
                className={active === i ? "active" : ""}
                onMouseEnter={() => setActive(i)}
              >
                <div className="choose-icon">
                  <svg viewBox="0 0 24 24">
                    <path d={r.icon} />
                  </svg>
                </div>
                <div className="choose-text">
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
