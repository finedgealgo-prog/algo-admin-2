import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import { useInView, useScrollFrame } from "../hooks";
import { useLanding } from "../LandingContext";

type Anim = "fade-up" | "rise-up" | "fade-left" | "fade-right" | "zoom-in";

type RevealProps = {
  as?: ElementType;
  anim?: Anim;
  /** ms to wait after entering the viewport before animating in */
  delay?: number;
  className?: string;
  children?: ReactNode;
  [prop: string]: unknown;
};

/** Fades/slides its element in once it scrolls into view. */
export function Reveal({ as: Tag = "div", anim = "fade-up", delay = 0, className = "", children, ...rest }: RevealProps) {
  const ref = useRef<HTMLElement>(null);
  const { ready } = useLanding();
  const inView = useInView(ref, { enabled: ready });
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!inView) return;
    // A timer rather than transition-delay, so hover transitions on the element stay instant
    const t = setTimeout(() => setShown(true), delay);
    return () => clearTimeout(t);
  }, [inView, delay]);

  return (
    <Tag ref={ref} className={`reveal ${shown ? "in" : ""} ${className}`} data-anim={anim} {...rest}>
      {children}
    </Tag>
  );
}

const splitWords = (line: string) => line.trim().split(/\s+/);

/** Heading whose letters slide in from the right; "\n" in `text` forces a line break. */
export function TextAnim({ as: Tag = "h2", text, className = "" }: { as?: ElementType; text: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const { ready } = useLanding();
  const inView = useInView(ref, { enabled: ready });
  let n = 0;

  return (
    <Tag ref={ref} className={`letter-rise ${inView ? "in" : ""} ${className}`}>
      {text.split("\n").map((line, li) => (
        <span key={li}>
          {li > 0 && <br />}
          {splitWords(line).map((word, wi) => (
            <span key={wi}>
              {wi > 0 && " "}
              <span className="w">
                {[...word].map((ch, ci) => (
                  <span key={ci} className="ch" style={{ transitionDelay: `${100 + n++ * 30}ms` }}>
                    {ch}
                  </span>
                ))}
              </span>
            </span>
          ))}
        </span>
      ))}
    </Tag>
  );
}

/** Heading whose letters turn from grey to solid as it travels up the viewport. */
export function ScrollFill({ as: Tag = "h2", text, className = "" }: { as?: ElementType; text: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);

  useScrollFrame(() => {
    const el = ref.current;
    if (!el) return;
    const letters = el.querySelectorAll(".ch");
    // Fills between 90% and 45% of the viewport height
    const top = el.getBoundingClientRect().top;
    const p = Math.min(Math.max((innerHeight * 0.9 - top) / (innerHeight * 0.45), 0), 1);
    const lit = Math.round(p * letters.length);
    letters.forEach((l, i) => l.classList.toggle("on", i < lit));
  });

  return (
    <Tag ref={ref} className={`scroll-fill ${className}`}>
      {splitWords(text).map((word, wi) => (
        <span key={wi}>
          {wi > 0 && " "}
          <span className="w">
            {[...word].map((ch, ci) => (
              <span key={ci} className="ch">
                {ch}
              </span>
            ))}
          </span>
        </span>
      ))}
    </Tag>
  );
}

/** Counts up from 0 to `target` (ease-out, 2s) the first time it is seen. */
export function Counter({ target }: { target: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { ready } = useLanding();
  const inView = useInView(ref, { enabled: ready });

  useEffect(() => {
    if (!inView) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min((now - start) / 2000, 1);
      if (ref.current) ref.current.textContent = Math.floor((1 - Math.pow(1 - p, 3)) * target).toLocaleString();
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inView, target]);

  return <span ref={ref}>0</span>;
}

export const ArrowIcon = () => (
  <svg viewBox="0 0 24 24">
    <path d="M7 17L17 7M8 7h9v9" />
  </svg>
);

/** Teal pill button whose arrow hops from the right to the left on hover. */
export function ArrowButton({ href, label, className = "", delay = 0 }: { href: string; label: string; className?: string; delay?: number }) {
  return (
    <Reveal as="a" href={href} anim="rise-up" delay={delay} className={`hop-btn ${className}`}>
      <span className="hop-icon hop-in">
        <ArrowIcon />
      </span>
      <span className="hop-label">{label}</span>
      <span className="hop-icon hop-out">
        <ArrowIcon />
      </span>
    </Reveal>
  );
}

export const Avatars = () => (
  <div className="avatars">
    <span />
    <span />
    <span />
    <span>+</span>
  </div>
);

/**
 * Moves at `speed` × page speed inside its parent frame (0.8 = 20% slower), lined up with
 * the frame when the frame is centred. The element overhangs its frame by 25% (CSS) and
 * the offset is clamped to that so no edge ever shows.
 */
export function SpeedLayer({ speed, className }: { speed: number; className: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useScrollFrame(() => {
    const el = ref.current;
    const frame = el?.parentElement?.getBoundingClientRect();
    if (!el || !frame || frame.bottom < 0 || frame.top > innerHeight) return;
    const dist = frame.top + frame.height / 2 - innerHeight / 2;
    const limit = frame.height * 0.25;
    const offset = Math.min(Math.max(-dist * (1 - speed), -limit), limit);
    el.style.transform = `translate3d(0, ${offset}px, 0)`;
  });

  return <div ref={ref} className={className} />;
}

/** Background layer that drifts by `factor` × its section's distance from the viewport centre. */
export function ParallaxLayer({ factor, className }: { factor: number; className: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useScrollFrame(() => {
    const el = ref.current;
    const rect = el?.parentElement?.getBoundingClientRect();
    if (!el || !rect || rect.bottom < 0 || rect.top > innerHeight) return;
    const offset = (rect.top + rect.height / 2 - innerHeight / 2) * factor;
    el.style.transform = `translate3d(0, ${offset}px, 0)`;
  });

  return <div ref={ref} className={className} />;
}
