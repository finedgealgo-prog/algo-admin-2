import { useEffect, useRef } from "react";

/** Dot that tracks the mouse plus a ring that trails it and grows over links/buttons. Mouse devices only. */
export default function CustomCursor({ onActiveChange }: { onActiveChange: (active: boolean) => void }) {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches) return;
    let mx = 0;
    let my = 0;
    let rx = 0;
    let ry = 0;
    let frame = 0;

    const onMove = (e: MouseEvent) => {
      mx = e.clientX;
      my = e.clientY;
      if (dotRef.current) dotRef.current.style.transform = `translate(${mx}px, ${my}px) translate(-50%, -50%)`;
      onActiveChange(true);
    };
    const onLeave = () => onActiveChange(false);
    const onOver = (e: MouseEvent) => {
      const hot = (e.target as Element).closest?.("a, button, .case-card");
      ringRef.current?.classList.toggle("hover", !!hot);
    };
    const follow = () => {
      rx += (mx - rx) * 0.15;
      ry += (my - ry) * 0.15;
      if (ringRef.current) ringRef.current.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%)`;
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseover", onOver);
    document.addEventListener("mouseleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [onActiveChange]);

  return (
    <>
      <div ref={dotRef} className="cursor-dot" />
      <div ref={ringRef} className="cursor-ring" />
    </>
  );
}
