import { useRef, useState } from "react";
import { useScrollFrame } from "../hooks";
import { useLanding } from "../LandingContext";

const RING = 2 * Math.PI * 24;

/** Back-to-top button whose ring fills with scroll progress. */
export default function BackToTop() {
  const { scrollTo } = useLanding();
  const [show, setShow] = useState(false);
  const ringRef = useRef<SVGCircleElement>(null);

  useScrollFrame(() => {
    const y = window.scrollY;
    setShow(y > 400);
    const max = document.documentElement.scrollHeight - innerHeight;
    if (ringRef.current && max > 0) ringRef.current.style.strokeDashoffset = String(RING - (y / max) * RING);
  });

  return (
    <button className={`back-top ${show ? "show" : ""}`} aria-label="Back to top" onClick={() => scrollTo(0)}>
      <svg viewBox="0 0 52 52">
        <circle ref={ringRef} cx="26" cy="26" r="24" style={{ strokeDasharray: RING }} />
      </svg>
      <span>↑</span>
    </button>
  );
}
