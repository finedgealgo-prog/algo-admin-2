import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** Runs `fn` once on mount and then at most once per animation frame on scroll/resize. */
export function useScrollFrame(fn: () => void) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let ticking = false;
    const run = () => {
      ticking = false;
      fnRef.current();
    };
    const schedule = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(run);
    };
    run();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
}

/** True once the element has entered the viewport (stays true). Waits while `enabled` is false. */
export function useInView<T extends Element>(
  ref: RefObject<T | null>,
  { enabled = true, threshold = 0.15, rootMargin = "0px 0px -60px 0px" } = {},
) {
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || inView) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setInView(true);
        io.disconnect();
      },
      { threshold, rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, enabled, inView, threshold, rootMargin]);

  return inView;
}

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

/**
 * Inertia scrolling for mouse wheels: the wheel sets a target and each frame the real scroll
 * position eases toward it. Native scroll stays the source of truth, so sticky/fixed elements,
 * observers and getBoundingClientRect keep working. Touch, keyboard and scrollbar stay native.
 * `isLocked` lets overlays (menu, video, preloader) opt out.
 */
export function useSmoothScroll(isLocked: () => boolean, smoothness = 2) {
  const lockedRef = useRef(isLocked);
  useEffect(() => {
    lockedRef.current = isLocked;
  });
  const toRef = useRef<(y: number) => void>((y) => window.scrollTo(0, y));

  useEffect(() => {
    let target = window.scrollY;
    let current = window.scrollY;
    let running = false;
    let last = 0;
    let frame = 0;
    const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
    const clamp = (v: number) => Math.min(Math.max(v, 0), maxScroll());

    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      // smoothness ≈ seconds to settle; frame-rate independent ease
      current += (target - current) * (1 - Math.exp((-6 / smoothness) * dt));
      if (Math.abs(target - current) < 0.5) current = target;
      window.scrollTo(0, current);
      if (current !== target) frame = requestAnimationFrame(step);
      else running = false;
    };
    const to = (y: number) => {
      if (!running) current = window.scrollY;
      target = clamp(y);
      if (running) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };
    toRef.current = to;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || lockedRef.current()) return; // pinch-zoom and overlays stay native
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      if (!running) current = target = window.scrollY;
      to(target + e.deltaY * unit);
    };
    const onScroll = () => {
      if (!running) target = current = window.scrollY;
    };

    const smooth = matchMedia("(pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (smooth) window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
    };
  }, [smoothness]);

  return useCallback((y: number) => toRef.current(y), []);
}
