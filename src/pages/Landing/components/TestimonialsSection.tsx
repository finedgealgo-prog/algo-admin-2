import { useEffect, useRef } from "react";
import { ArrowButton, Avatars, Reveal, TextAnim } from "./Common";

type Testimonial = { quote: string; name: string; role: string; avatar: string };

const TESTIMONIALS: Testimonial[] = [
  { quote: "FinEdgeAlgo rebuilt our go-to-market plan in six weeks. Revenue is up 40% and the whole leadership team is finally pulling in the same direction.", name: "Priya Raman", role: "CEO, Lumora", avatar: "a1" },
  { quote: "Their strategists and engineers worked like part of our own team. The new platform launched on time and under budget.", name: "Daniel Brooks", role: "CTO, Quantix", avatar: "a2" },
  { quote: "Clear communication, honest advice and real results. The first consultancy we have renewed three years in a row.", name: "Arjun Mehta", role: "Founder, Zenpath", avatar: "a3" },
  { quote: "They helped us cut operating costs by 30% without slowing growth. Every recommendation came with data behind it.", name: "Sofia Martins", role: "COO, Vertex", avatar: "a4" },
  { quote: "From the first workshop we felt heard. The roadmap they built is still what our board refers to every quarter.", name: "Kenji Watanabe", role: "Co-Founder, Orbitly", avatar: "a5" },
  { quote: "Fast, focused and genuinely invested in our success. Our hiring pipeline doubled within two months of working together.", name: "Meera Iyer", role: "Head of People, Cloudnest", avatar: "a6" },
];

// Left column gets the 1st/3rd/5th, right column the rest
const COLUMNS = [TESTIMONIALS.filter((_, i) => i % 2 === 0), TESTIMONIALS.filter((_, i) => i % 2 === 1)];

const Card = ({ t, hidden }: { t: Testimonial; hidden?: boolean }) => (
  <figure className="tw-card" aria-hidden={hidden || undefined}>
    <div className="tw-stars">★★★★★</div>
    <blockquote>{t.quote}</blockquote>
    <figcaption>
      <span className={`avatar ${t.avatar}`} />
      <div>
        <strong>{t.name}</strong>
        <span>{t.role}</span>
      </div>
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
            What clients say
          </Reveal>
          <TextAnim text={"Loved by teams\nthat love to grow."} />
          <Reveal as="p" anim="rise-up" delay={300}>
            Hear from the founders and leaders who trusted us with their biggest growth decisions.
          </Reveal>
          <Reveal anim="rise-up" delay={400} className="tw-rating">
            <strong>4.9</strong>
            <div>
              <div className="tw-stars">★★★★★</div>
              <span>from 2,000+ verified reviews</span>
            </div>
          </Reveal>
          <Reveal anim="rise-up" delay={500} className="tw-proof">
            <Avatars />
            <p>
              Join <b>850+</b> companies growing with us
            </p>
          </Reveal>
          <ArrowButton href="#contact" label="Start your project" delay={600} />
        </div>
        <Reveal anim="fade-left" delay={200} className="tw-wall-wrap">
          {/* ▲/◀ brings earlier cards back; ▼/▶ shows the next ones */}
          <div className="tw-controls">
            <button aria-label="Show previous reviews" onClick={() => nudgeRef.current(1)}>
              <svg viewBox="0 0 24 24">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
            <span className="tw-controls-line" />
            <button aria-label="Show more reviews" onClick={() => nudgeRef.current(-1)}>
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
                  {col.map((t) => (
                    <Card key={t.name} t={t} />
                  ))}
                  {col.map((t) => (
                    <Card key={`${t.name}-copy`} t={t} hidden />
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
