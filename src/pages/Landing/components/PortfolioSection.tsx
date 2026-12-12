import { useEffect, useRef } from "react";
import { ArrowButton, ArrowIcon, Reveal, TextAnim } from "./Common";

const WORKS = [
  { step: "Step 1", title: "Create your rules: what to buy or sell, when to enter and where to stop.", art: "art-p1" },
  { step: "Step 2", title: "Test them on past market data and check the worst days, not only the best.", art: "art-p2" },
  { step: "Step 3", title: "Practise without real money first. Go live when you are ready.", art: "art-p3" },
];

// Staggered timeline (1s per card, 0.3s apart); SCRUB ≈ seconds the motion trails the scroll
const STAGGER = 0.3;
const SCRUB = 2;

export default function PortfolioSection() {
  const listRef = useRef<HTMLUListElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);

  // Cards slide in from the right, driven by scroll position: from "list top hits viewport
  // bottom" to "list bottom hits 40%". The shown progress eases toward the real one.
  useEffect(() => {
    let target = 0;
    let shown = 0;
    let frame = 0;
    let last = 0;
    const enabled = () => innerWidth >= 1199;

    const render = () => {
      const total = 1 + STAGGER * (cardRefs.current.length - 1);
      cardRefs.current.forEach((card, i) => {
        if (!card) return;
        if (!enabled()) {
          card.style.transform = "";
          return;
        }
        const t = Math.min(Math.max(shown * total - i * STAGGER, 0), 1);
        const eased = 1 - (1 - t) * (1 - t);
        card.style.transform = `translate3d(${(1 - eased) * 100}%, 0, 0)`;
      });
    };
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      shown += (target - shown) * (1 - Math.exp((-6 / SCRUB) * dt));
      if (Math.abs(target - shown) < 0.0005) shown = target;
      render();
      frame = shown !== target ? requestAnimationFrame(step) : 0;
    };
    const update = () => {
      const list = listRef.current;
      if (!list) return;
      const r = list.getBoundingClientRect();
      const start = r.top - innerHeight;
      const end = r.bottom - innerHeight * 0.4;
      target = Math.min(Math.max(-start / (end - start), 0), 1);
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };

    render();
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <section className="portfolio" id="projects">
      <svg className="portfolio-lines" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 200 C 240 120, 420 260, 720 170 S 1200 90, 1440 160" />
        <path d="M0 230 C 260 150, 460 280, 740 200 S 1220 120, 1440 190" />
        <path d="M0 255 C 280 180, 500 300, 760 230 S 1240 150, 1440 220" />
      </svg>
      <div className="container portfolio-grid">
        <div className="portfolio-side">
          {/* Sticky: stays pinned while the cards scroll past */}
          <div className="portfolio-pin">
            <Reveal as="span" anim="rise-up" className="pill-title">
              How It Works
            </Reveal>
            <TextAnim text="Create. Test. Go Live." />
            <Reveal as="p" anim="rise-up" delay={300}>
              Three simple steps. No coding needed.
            </Reveal>
            <ArrowButton href="#pricing" label="See plans" delay={500} />
          </div>
        </div>
        <ul ref={listRef} className="case-list">
          {WORKS.map((w, i) => (
            <li
              key={w.step}
              className="case-card"
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
            >
              {/* Two copies of the image for the stretch-and-blur hover swap */}
              <div className="case-thumb">
                <div className={`art ${w.art}`} />
                <div className={`art ${w.art}`} />
              </div>
              <div className="case-body">
                <span>[{w.step}]</span>
                <h3>
                  <a href="#pricing">{w.title}</a>
                </h3>
                <a href="#pricing" className="case-link" aria-label="See plans">
                  <ArrowIcon />
                </a>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
