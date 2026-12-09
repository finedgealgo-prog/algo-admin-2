// BacktestCheckbox.tsx
// Themed checkbox for the Crypto → Strategy Backtest page. A real (visually hidden)
// <input type="checkbox"> keeps keyboard / screen-reader behaviour; the box is drawn on top:
//   unchecked → outlined card box, teal border on hover
//   checked   → solid teal with a white tick that pops in
//   partial   → solid teal with a white dash (select-all when only some rows are picked)
type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  size?: "sm" | "md";
  title?: string;
  label?: string; // accessible name when there is no visible label
};

export default function BacktestCheckbox({ checked, onChange, indeterminate = false, size = "md", title, label }: Props) {
  const on = checked || indeterminate;
  const box = size === "sm" ? "h-[18px] w-[18px] rounded-[5px]" : "h-5 w-5 rounded-md";
  return (
    <label className="group relative inline-flex shrink-0 cursor-pointer items-center" title={title}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        aria-label={label}
        aria-checked={indeterminate ? "mixed" : checked}
        onChange={(e) => onChange(indeterminate ? true : e.target.checked)}
      />
      <span
        className={`${box} flex items-center justify-center border-2 transition-all duration-200 peer-focus-visible:ring-4 peer-focus-visible:ring-primary/25 ${
          on
            ? "border-primary bg-primary shadow-[0_4px_10px_-4px_rgb(var(--nx-primary-rgb)/0.9)]"
            : "border-border bg-card group-hover:border-primary group-hover:bg-primary/5"
        }`}
      >
        {indeterminate ? (
          <svg viewBox="0 0 16 16" className="h-3 w-3 text-white">
            <path d="M3.5 8h9" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 16 16"
            className={`h-3 w-3 text-white transition-all duration-200 ${checked ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}
          >
            <path d="M3.2 8.4l3 3 6.6-6.8" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </label>
  );
}
