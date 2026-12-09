// DateInput.tsx
// ─────────────
// The site's date / month field, used in place of <input type="date"> and <input type="month">.
// The whole field is a button: a click anywhere on it opens a themed calendar. The calendar opens in
// a portal (so a modal or a scrolling card never clips it), below the field or above it when there is
// no room. Click the title to jump by month, then by year. Values stay ISO: "YYYY-MM-DD", or "YYYY-MM"
// with mode="month". `className` styles the field like the input it replaces.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

type Props = {
  value: string;
  onChange: (value: string) => void;
  mode?: "date" | "month";
  min?: string;
  max?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  /** show a "Clear" button in the calendar */
  clearable?: boolean;
  id?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
};

function label(value: string, mode: "date" | "month") {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m) return value;
  if (mode === "month") return `${MONTHS_FULL[m - 1]} ${y}`;
  const dow = new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "short" });
  return `${pad(d)} ${MONTHS[m - 1]} ${y} · ${dow}`;
}

const POP_W = 296;

export default function DateInput({ value, onChange, mode = "date", min, max, disabled, className = "", placeholder, clearable, id }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"days" | "months" | "years">(mode === "month" ? "months" : "days");
  const base = value || (mode === "month" ? todayIso().slice(0, 7) : todayIso());
  const [cursor, setCursor] = useState(() => ({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 }));
  const [style, setStyle] = useState<CSSProperties>({});

  const show = () => {
    if (disabled) return;
    const b = value || (mode === "month" ? todayIso().slice(0, 7) : todayIso());
    setCursor({ y: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 });
    setView(mode === "month" ? "months" : "days");
    setOpen((o) => !o);
  };

  // place the calendar under the field (or above it), and follow it on scroll / resize
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const h = pop.current?.offsetHeight ?? 340;
      const below = window.innerHeight - r.bottom;
      const top = below < h + 12 && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8));
      setStyle({ position: "fixed", top, left, width: POP_W });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, view]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !ref.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation(); // close the calendar, not the modal behind it
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const outDay = (d: string) => (!!min && d < min) || (!!max && d > max);
  const outMonth = (ym: string) => (!!min && ym < min.slice(0, 7)) || (!!max && ym > max.slice(0, 7));
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  const { y, m } = cursor;
  const today = todayIso();
  const step = (n: number) => setCursor(({ y, m }) => {
    const t = y * 12 + m + n;
    return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
  });

  const days = () => {
    const first = (new Date(y, m, 1).getDay() + 6) % 7; // Monday first
    const count = new Date(y, m + 1, 0).getDate();
    const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
    while (cells.length % 7) cells.push(null);
    return cells;
  };
  const yearStart = Math.floor(y / 12) * 12;

  const navBtn = "flex h-8 w-8 items-center justify-center rounded-lg text-body transition hover:bg-primary/10 hover:text-primary";
  const cellBase = "flex items-center justify-center rounded-lg text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-30";

  return (
    <>
      <button
        ref={ref}
        id={id}
        type="button"
        disabled={disabled}
        onClick={show}
        className={`flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${className} ${open ? "border-primary! ring-4 ring-primary/15" : ""}`}
      >
        <span className={`truncate ${value ? "" : "text-muted"}`}>{value ? label(value, mode) : placeholder ?? (mode === "month" ? "Select month" : "Select date")}</span>
        <CalendarDays size={15} className={`shrink-0 ${open ? "text-primary" : "text-muted"}`} />
      </button>

      {open && createPortal(
        <div ref={pop} style={style} onMouseDown={(e) => e.stopPropagation() /* keep outside-click handlers (dropdowns) from closing */} className="z-[100000] overflow-hidden rounded-2xl border border-border bg-card font-body shadow-[0_18px_40px_-12px_rgba(1,19,22,0.35)]">
          <div className="h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
          <div className="flex items-center justify-between px-3 pt-3">
            <button type="button" className={navBtn} aria-label="Previous"
              onClick={() => (view === "days" ? step(-1) : view === "months" ? step(-12) : step(-144))}>
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="rounded-lg px-3 py-1 font-heading text-[14px] font-bold text-heading transition hover:bg-primary/10 hover:text-primary"
              onClick={() => setView(view === "days" ? "months" : "years")}>
              {view === "days" ? `${MONTHS_FULL[m]} ${y}` : view === "months" ? y : `${yearStart} – ${yearStart + 11}`}
            </button>
            <button type="button" className={navBtn} aria-label="Next"
              onClick={() => (view === "days" ? step(1) : view === "months" ? step(12) : step(144))}>
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="px-3 pb-2 pt-2">
            {view === "days" && (
              <>
                <div className="mb-1 grid grid-cols-7 text-center text-[10.5px] font-bold uppercase tracking-wide text-muted">
                  {DOW.map((d) => <span key={d} className="py-1">{d}</span>)}
                </div>
                <div className="grid grid-cols-7 gap-0.5">
                  {days().map((d, i) => {
                    if (!d) return <span key={i} />;
                    const v = iso(y, m, d);
                    const sel = v === value;
                    return (
                      <button key={i} type="button" disabled={outDay(v)} onClick={() => pick(v)}
                        className={`${cellBase} h-9 ${sel ? "bg-primary text-white shadow-sm" : v === today ? "text-primary ring-1 ring-primary/50 hover:bg-primary/10" : i % 7 >= 5 ? "text-muted hover:bg-primary/10 hover:text-primary" : "text-heading hover:bg-primary/10 hover:text-primary"}`}>
                        {d}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {view === "months" && (
              <div className="grid grid-cols-3 gap-1.5 py-1">
                {MONTHS.map((name, i) => {
                  const ym = `${y}-${pad(i + 1)}`;
                  const sel = mode === "month" ? value === ym : value.slice(0, 7) === ym;
                  return (
                    <button key={name} type="button" disabled={outMonth(ym)}
                      onClick={() => (mode === "month" ? pick(ym) : (setCursor({ y, m: i }), setView("days")))}
                      className={`${cellBase} h-11 ${sel ? "bg-primary text-white" : ym === today.slice(0, 7) ? "text-primary ring-1 ring-primary/50 hover:bg-primary/10" : "text-heading hover:bg-primary/10 hover:text-primary"}`}>
                      {name}
                    </button>
                  );
                })}
              </div>
            )}

            {view === "years" && (
              <div className="grid grid-cols-3 gap-1.5 py-1">
                {Array.from({ length: 12 }, (_, i) => yearStart + i).map((yr) => (
                  <button key={yr} type="button"
                    disabled={(!!min && yr < Number(min.slice(0, 4))) || (!!max && yr > Number(max.slice(0, 4)))}
                    onClick={() => { setCursor({ y: yr, m }); setView("months"); }}
                    className={`${cellBase} h-11 ${String(yr) === value.slice(0, 4) ? "bg-primary text-white" : String(yr) === today.slice(0, 4) ? "text-primary ring-1 ring-primary/50 hover:bg-primary/10" : "text-heading hover:bg-primary/10 hover:text-primary"}`}>
                    {yr}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border bg-surface-alt/40 px-3 py-2">
            {clearable && value ? (
              <button type="button" className="rounded-md px-2 py-1 text-[12px] font-semibold text-muted hover:text-red-500" onClick={() => pick("")}>Clear</button>
            ) : <span />}
            {(() => {
              const t = mode === "month" ? today.slice(0, 7) : today;
              const blocked = mode === "month" ? outMonth(t) : outDay(t);
              return (
                <button type="button" disabled={blocked} onClick={() => pick(t)}
                  className="rounded-md bg-primary/10 px-3 py-1 text-[12px] font-bold text-primary transition hover:bg-primary hover:text-white disabled:opacity-40">
                  {mode === "month" ? "This month" : "Today"}
                </button>
              );
            })()}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
