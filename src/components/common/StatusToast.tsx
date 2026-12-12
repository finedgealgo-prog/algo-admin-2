import { useEffect, useRef, useState } from "react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export type ToastMessage = {
  id: number;
  message: string;
  variant: ToastVariant;
  title?: string;
  durationMs?: number;
};

type StatusToastProps = {
  toast: ToastMessage | null;
  onClose: () => void;
};

const toneClasses: Record<
  ToastVariant,
  {
    border: string;
    iconWrap: string;
    icon: string;
    progress: string;
    title: string;
  }
> = {
  success: {
    border: "border-border",
    iconWrap: "bg-emerald-500/10",
    icon: "text-emerald-600",
    progress: "from-emerald-500 to-emerald-500",
    title: "Success",
  },
  error: {
    border: "border-red-500/30",
    iconWrap: "bg-red-500/10",
    icon: "text-red-600",
    progress: "from-red-500 to-amber-500",
    title: "Error",
  },
  warning: {
    border: "border-amber-500/30",
    iconWrap: "bg-amber-500/10",
    icon: "text-amber-600",
    progress: "from-amber-500 to-amber-500",
    title: "Warning",
  },
  info: {
    border: "border-primary/25",
    iconWrap: "bg-primary/10",
    icon: "text-primary",
    progress: "from-primary to-primary",
    title: "Info",
  },
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === "success") {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
        <path d="M8.5 12.2l2.4 2.4 4.9-5.3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (variant === "error") {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 8v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="12" cy="15.8" r="1" fill="currentColor" />
      </svg>
    );
  }

  if (variant === "warning") {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <path d="M12 4.75 20 18.5H4L12 4.75Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M12 9.5v4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="12" cy="16.6" r="1" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 10.25v5.05" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="12" cy="7.55" r="1" fill="currentColor" />
    </svg>
  );
}

export default function StatusToast({ toast, onClose }: StatusToastProps) {
  const [progress, setProgress] = useState(100);
  // Every call site passes onClose as an inline arrow function
  // (`onClose={() => setX(null)}`), so it's a new reference on every render
  // of the parent — including renders that have nothing to do with the
  // toast (e.g. Chart.tsx re-rendering on every live price tick). Depending
  // on it directly below used to tear down and restart the close timer on
  // every one of those renders, so on a frequently-re-rendering page the
  // timer could be reset indefinitely and the toast would never auto-close.
  // A ref sidesteps that: the effect only depends on `toast` itself (stable
  // across unrelated re-renders, only changes when a new toast is actually
  // set), while still always calling the latest onClose when the timer fires.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!toast) return;

    const durationMs = toast.durationMs ?? 3000;
    setProgress(100);

    const progressTimer = window.setTimeout(() => setProgress(0), 20);
    const closeTimer = window.setTimeout(() => onCloseRef.current(), durationMs);

    return () => {
      window.clearTimeout(progressTimer);
      window.clearTimeout(closeTimer);
    };
  }, [toast]);

  if (!toast) return null;

  const tone = toneClasses[toast.variant];

  return (
    <div className="pointer-events-none fixed right-6 top-24 z-[100000]">
      <div
        key={toast.id}
        role="status"
        aria-live="polite"
        className={`pointer-events-auto relative grid min-w-[min(320px,calc(100vw-32px))] max-w-[min(320px,calc(100vw-32px))] grid-cols-[auto_1fr_auto] items-center gap-2.5 overflow-hidden rounded-[14px] border bg-card px-3 py-2.5 shadow-[0_16px_40px_rgba(15,23,42,0.16)] animate-[toastSlideIn_.42s_cubic-bezier(0.22,1,0.36,1)] ${tone.border}`}
      >
        <div className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] ${tone.iconWrap} ${tone.icon}`}>
          <ToastIcon variant={toast.variant} />
        </div>
        <div className="min-w-0">
          <span className="block text-[13px] font-semibold leading-5 text-heading">
            {toast.title || tone.title}
          </span>
          <span className="block text-[13px] leading-[1.25rem] text-body">
            {toast.message}
          </span>
        </div>
        <button
          type="button"
          className="self-center border-0 bg-transparent p-0 text-2xl leading-none text-muted transition hover:text-muted"
          onClick={onClose}
          aria-label="Close message"
        >
          ×
        </button>
        <span
          aria-hidden="true"
          className={`absolute bottom-0 left-0 h-1 bg-gradient-to-r ${tone.progress}`}
          style={{ width: `${progress}%`, transition: `width ${toast.durationMs ?? 3000}ms linear` }}
        />
      </div>
      <style>{`
        @keyframes toastSlideIn {
          from {
            opacity: 0;
            transform: translate3d(56px, 0, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
      `}</style>
    </div>
  );
}
