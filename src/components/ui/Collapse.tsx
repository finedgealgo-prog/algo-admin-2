import type React from "react";
import { useEffect, useState } from "react";

// same 0.5s as the landing page FAQ accordion
const DURATION_MS = 500;

/**
 * Animated stand-in for `{open && children}`: the content slides open / closed
 * (grid-rows 0fr ↔ 1fr) and is still unmounted once closed, so whatever it renders
 * mounts and unmounts at the same moments as the plain conditional would.
 */
export default function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // two frames: let the collapsed (0fr) state paint first so the opening transitions
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), DURATION_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!mounted) return null;
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
      }`}
      style={{ transitionDuration: `${DURATION_MS}ms` }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
