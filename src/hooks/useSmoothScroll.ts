import { useEffect } from "react";

// App-wide inertia wheel scrolling — the landing page's useSmoothScroll (pages/Landing/hooks.ts),
// with the window still the source of truth. The wheel stays native whenever smoothing it would
// fight something else on the page:
//   • the wheel is over an element that can itself scroll that way (dropdowns, side lists, tables)
//   • over a chart (ApexCharts zooms with the wheel) or anything marked data-native-scroll
//   • a popup has locked the page (Modal sets body overflow hidden)
//   • horizontal / shift / pinch-zoom wheels
function scrollsItself(start: EventTarget | null, dy: number): boolean {
  for (let el = start instanceof Element ? start : null; el && el !== document.body; el = el.parentElement) {
    if (el.matches(".apexcharts-canvas, [data-native-scroll]")) return true;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) {
      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      if ((dy < 0 && !atTop) || (dy > 0 && !atBottom)) return true;
    }
  }
  return false;
}

export function useSmoothScroll(smoothness = 2) {
  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (document.body.style.overflow === "hidden" || scrollsItself(e.target, e.deltaY)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      if (!running) current = target = window.scrollY;
      target = clamp(target + e.deltaY * unit);
      if (running) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };
    const onScroll = () => {
      if (!running) target = current = window.scrollY;
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
    };
  }, [smoothness]);
}
