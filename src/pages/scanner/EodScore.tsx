import { useDeferredValue, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import { CalendarDays as CalenderIcon } from "lucide-react";

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:8010/algo").replace(/\/+$/, "");
const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const DEFAULT_FORMULA = "((70% * 6 Month Volatility) + (20% * 3 Month Performance) + (10% * 1 Year Performance)) / 3 Month Volatility";
const PAGE_SIZE_OPTIONS = [5, 10, 15, 50, 100];
const INVEST_BROKER_USER_ID = "69dcf52711877c164638d2a7";

const METRIC_ITEMS = [
  "1 Day Performance", "2 Day Performance", "3 Day Performance", "4 Day Performance", "5 Day Performance", "6 Day Performance",
  "1 Week Performance", "2 Week Performance", "3 Week Performance",
  "1 Month Performance", "2 Month Performance", "3 Month Performance", "4 Month Performance", "5 Month Performance", "6 Month Performance",
  "7 Month Performance", "8 Month Performance", "9 Month Performance", "10 Month Performance", "11 Month Performance",
  "1 Year Performance",
  "1 Day Volatility", "2 Day Volatility", "3 Day Volatility", "4 Day Volatility", "5 Day Volatility", "6 Day Volatility",
  "1 Week Volatility", "2 Week Volatility", "3 Week Volatility",
  "1 Month Volatility", "2 Month Volatility", "3 Month Volatility", "4 Month Volatility", "5 Month Volatility", "6 Month Volatility",
  "7 Month Volatility", "8 Month Volatility", "9 Month Volatility", "10 Month Volatility", "11 Month Volatility",
  "1 Year Volatility",
  "1 Day Slope", "2 Day Slope", "3 Day Slope", "4 Day Slope", "5 Day Slope", "6 Day Slope",
  "1 Week Slope", "2 Week Slope", "3 Week Slope",
  "1 Month Slope", "2 Month Slope", "3 Month Slope", "4 Month Slope", "5 Month Slope", "6 Month Slope",
  "7 Month Slope", "8 Month Slope", "9 Month Slope", "10 Month Slope", "11 Month Slope",
  "1 Year Slope",
];

type OptionItem = {
  label: string;
  value: string;
};

type ScoreRow = Record<string, unknown>;

type InvestmentRow = Record<string, unknown> & {
  rank: number;
  universe: string;
  symbol: string;
  sector: string;
  last_price: number;
  score: number;
  qty: number;
  amount: number;
  Investment: number;
};

type CapitalSummary = {
  total_capital: number;
  used_capital: number;
  remaining_capital: number;
};

type BrokerRecord = {
  _id: string;
  name?: string;
  broker_name?: string;
  broker_icon?: string;
  broker_type?: string;
  user_id?: string;
  is_logged_in?: boolean;
  session_expired?: boolean;
};

type InvestBrokerOption = {
  value: string;
  label: string;
  brokerType: "live" | "paper";
  isLoggedIn: boolean;
};

type PortfolioOption = {
  _id?: string;
  name?: string;
};

type TableColumn = {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  formatter?: (value: unknown, row: Record<string, unknown>) => string;
};

type TableOptions = {
  rowSelectable: boolean;
  hideRowSelectionCheckbox: boolean;
  multiSelectable: boolean;
  showToolbar: boolean;
  columnHideable: boolean;
  columnSortable: boolean;
  columnPinnable: boolean;
  rowHover: boolean;
  rowStriped: boolean;
  showPaginator: boolean;
  loadingStatus: boolean;
  columnResizable: boolean;
};

type SortState = {
  key: string;
  direction: "asc" | "desc";
} | null;

type FilterState = {
  indices: string[];
  sectors: string[];
  minPrice: string;
  maxPrice: string;
  scoreDate: string;
  formula: string;
  capital: string;
  topN: string;
  scoreModel: string;
};

type MultiSelectProps = {
  label: string;
  required?: boolean;
  options: OptionItem[];
  values: string[];
  placeholder: string;
  onChange: (values: string[]) => void;
};

type ScoreDateFieldProps = {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
};

type CalendarView = 0 | 1 | 2;

const DEFAULT_FILTERS: FilterState = {
  indices: ["nifty_50"],
  sectors: [],
  minPrice: "0",
  maxPrice: "0",
  scoreDate: todayYmd(),
  formula: DEFAULT_FORMULA,
  capital: "1000000",
  topN: "12",
  scoreModel: "current",
};

const DEFAULT_TABLE_OPTIONS: TableOptions = {
  rowSelectable: true,
  hideRowSelectionCheckbox: false,
  multiSelectable: true,
  showToolbar: true,
  columnHideable: true,
  columnSortable: true,
  columnPinnable: true,
  rowHover: true,
  rowStriped: true,
  showPaginator: true,
  loadingStatus: false,
  columnResizable: false,
};

const scoreColumns: TableColumn[] = [
  { key: "rank", label: "Rank", align: "center" },
  { key: "universe", label: "Universe" },
  { key: "symbol", label: "Symbol" },
  { key: "sector", label: "Sector" },
  { key: "last_price", label: "Last Price", align: "right", formatter: (value) => formatNumber(value, 2) },
  { key: "score", label: "Score", align: "right", formatter: (value) => formatNumber(value, 6) },
  // Performance
  { key: "perf_1D", label: "1D Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "perf_1W", label: "1W Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "perf_1M", label: "1M Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "perf_3M", label: "3M Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "perf_6M", label: "6M Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "perf_1Y", label: "1Y Perf", align: "right", formatter: (value) => formatNumber(value, 4) },
  // Volatility
  { key: "vol_1D", label: "1D Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "vol_1W", label: "1W Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "vol_1M", label: "1M Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "vol_3M", label: "3M Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "vol_6M", label: "6M Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "vol_1Y", label: "1Y Vol", align: "right", formatter: (value) => formatNumber(value, 4) },
  // Slope
  { key: "slope_1D", label: "1D Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "slope_1W", label: "1W Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "slope_1M", label: "1M Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "slope_3M", label: "3M Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "slope_6M", label: "6M Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
  { key: "slope_1Y", label: "1Y Slope", align: "right", formatter: (value) => formatNumber(value, 4) },
];

const investmentColumns: TableColumn[] = [
  { key: "rank", label: "Rank", align: "center" },
  { key: "universe", label: "Universe" },
  { key: "symbol", label: "Symbol" },
  { key: "sector", label: "Sector" },
  { key: "last_price", label: "Last Price", align: "right", formatter: (value) => formatNumber(value, 2) },
  { key: "score", label: "Score", align: "right", formatter: (value) => formatNumber(value, 6) },
  { key: "qty", label: "Qty", align: "right", formatter: (value) => formatNumber(value, 0) },
  { key: "amount", label: "Amount", align: "right", formatter: (value) => formatCurrency(value) },
  { key: "Investment", label: "Allocation", align: "right", formatter: (value) => formatCurrency(value) },
];

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

function scopeCss(css: string, scope: string): string {
  return css.replace(/(^|[{}])\s*([^@{}][^{]*)\{/g, (match, prefix: string, selectors: string) => {
    const scopedSelectors = selectors
      .split(",")
      .map((selector) => selector.trim())
      .filter(Boolean)
      .map((selector) => (selector.startsWith(scope) ? selector : `${scope} ${selector}`))
      .join(", ");
    if (!scopedSelectors) return match;
    return `${prefix}\n  ${scopedSelectors} {`;
  });
}

function formatCurrency(value: unknown) {
  const numeric = toFiniteNumber(value);
  return `₹${numeric.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatNumber(value: unknown, digits = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return numeric.toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function toFiniteNumber(value: unknown, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function validateFormula(formula: string): string {
  if (!formula.trim()) return "";
  let depth = 0;
  for (const ch of formula) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < 0) return "Unmatched closing bracket ')'";
  }
  if (depth > 0) return `Unclosed bracket '(' — ${depth} closing ')' missing`;
  if (/[+\-*/]\s*$/.test(formula.trimEnd())) return "Formula cannot end with an operator";
  if (/[+\-*/]\s*[+*/]/.test(formula)) return "Consecutive operators are not allowed";
  return "";
}

function getStringValue(value: unknown) {
  return typeof value === "string" ? value : String(value ?? "");
}

function getRank(row: Record<string, unknown>) {
  const rank = row.rank ?? row.Rank ?? row.rank_no;
  return toFiniteNumber(rank, Number.MAX_SAFE_INTEGER);
}

function getRowId(row: Record<string, unknown>) {
  return [getStringValue(row.symbol), getStringValue(row.universe), getRank(row)].join("|");
}

function compareValues(left: unknown, right: unknown) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  const leftFinite = Number.isFinite(leftNumber);
  const rightFinite = Number.isFinite(rightNumber);

  if (leftFinite && rightFinite) {
    return leftNumber - rightNumber;
  }

  return getStringValue(left).localeCompare(getStringValue(right), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

const METRIC_SUFFIXES = ["1D","2D","3D","4D","5D","6D","1W","2W","3W","1M","2M","3M","4M","5M","6M","7M","8M","9M","10M","11M","1Y"] as const;

function normalizeScoreRows(payload: unknown): ScoreRow[] {
  if (!Array.isArray(payload)) return [];
  return payload.map((entry) => {
    const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const normalized: Record<string, unknown> = {
      ...row,
      rank: getRank(row),
      universe: getStringValue(row.universe),
      symbol: getStringValue(row.symbol),
      sector: getStringValue(row.sector),
      last_price: toFiniteNumber(row.last_price),
      score: toFiniteNumber(row.score),
    };
    for (const sfx of METRIC_SUFFIXES) {
      normalized[`perf_${sfx}`]  = toFiniteNumber(row[`perf_${sfx}`], NaN);
      normalized[`vol_${sfx}`]   = toFiniteNumber(row[`vol_${sfx}`], NaN);
      normalized[`slope_${sfx}`] = toFiniteNumber(row[`slope_${sfx}`], NaN);
    }
    return normalized;
  });
}

function generateInvestmentPortfolio(rows: ScoreRow[], totalCapital: number, topN: number) {
  const safeTopN = Math.max(1, topN);
  const rankedRows = [...rows].sort((left, right) => getRank(left) - getRank(right)).slice(0, safeTopN);
  const equalInvestment = totalCapital / safeTopN;
  let usedCapital = 0;

  const portfolio: InvestmentRow[] = rankedRows.map((row) => {
    const lastPrice = toFiniteNumber(row.last_price);
    const quantity = lastPrice > 0 ? Math.floor(equalInvestment / lastPrice) : 0;
    const amount = quantity * lastPrice;
    usedCapital += amount;

    return {
      ...row,
      rank: getRank(row),
      universe: getStringValue(row.universe),
      symbol: getStringValue(row.symbol),
      sector: getStringValue(row.sector),
      last_price: lastPrice,
      score: toFiniteNumber(row.score),
      qty: quantity,
      amount,
      Investment: equalInvestment,
    };
  });

  // Equal-split slots leave stocks priced above `equalInvestment` at qty 0, while their
  // share of capital sits idle in the pool. Reallocate that leftover pool, rank by rank,
  // to buy at least one share of any zero-qty stock that the pool can now afford.
  let leftoverCapital = totalCapital - usedCapital;
  for (const entry of portfolio) {
    if (entry.qty === 0 && entry.last_price > 0 && leftoverCapital >= entry.last_price) {
      entry.qty = 1;
      entry.amount = entry.last_price;
      leftoverCapital -= entry.last_price;
      usedCapital += entry.last_price;
    }
  }

  const summary: CapitalSummary = {
    total_capital: totalCapital,
    used_capital: Number(usedCapital.toFixed(2)),
    remaining_capital: Number((totalCapital - usedCapital).toFixed(2)),
  };

  return { portfolio, summary };
}

function getVisibleColumns(columns: TableColumn[], rows: Record<string, unknown>[]) {
  return columns.filter((column) =>
    rows.some((row) => {
      const value = row[column.key];
      return value !== undefined && value !== null && value !== "";
    }),
  );
}

const CALENDAR_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const CALENDAR_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CALENDAR_PREV_NEXT_TITLES = ["1 Mo", "1 Yr", "10 Yr"] as const;
const CALENDAR_WEEK_START = 0;
const CALENDAR_YEAR_RANGE: [number, number] = [2017, 2035];

function parseYmdDate(value: string) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  parsed.setHours(0, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function cloneDate(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toYmdDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDisplayInputDate(value: string) {
  const parsed = parseYmdDate(value);
  if (!parsed) return "";
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const year = parsed.getFullYear();
  return `${day}/${month}/${year}`;
}

function lastDateInMonth(date: Date, delta = 0) {
  return new Date(date.getFullYear(), date.getMonth() + delta + 1, 0).getDate();
}

function pushToLastDay(oldDate: Date, newDate: Date) {
  const adjusted = cloneDate(newDate);
  if (oldDate.getDate() !== adjusted.getDate()) {
    adjusted.setMonth(adjusted.getMonth() - 1, lastDateInMonth(adjusted, -1));
  }
  return adjusted;
}

function daysFromLastMonth(date: Date, weekStart = CALENDAR_WEEK_START) {
  const month = date.getMonth();
  const year = date.getFullYear();
  let firstDay = new Date(year, month, 1).getDay() - weekStart;
  if (firstDay < 0) firstDay += 7;
  const values: number[] = [];
  const lastDate = lastDateInMonth(date, -1);
  const offsetStart = lastDate - firstDay + 1;
  for (let index = offsetStart; index <= lastDate; index += 1) values.push(index);
  return values;
}

function daysFromThisMonth(date: Date) {
  const max = lastDateInMonth(date, 0);
  return Array.from({ length: max }, (_, index) => index + 1);
}

function daysFromNextMonth(prev: number[], current: number[]) {
  const soFar = prev.length + current.length;
  const mod = soFar % 7;
  if (mod === 0) return [];
  return Array.from({ length: 7 - mod }, (_, index) => index + 1);
}

function yearsForDecade(date: Date, range: [number, number]) {
  const [startYear, endYear] = range;
  const year = date.getFullYear();
  let fromYear = startYear;

  while (!(fromYear >= startYear && fromYear <= endYear && year >= fromYear && year <= fromYear + 9)) {
    fromYear += 1;
  }

  const years: number[] = [];
  for (let nextYear = fromYear; nextYear < fromYear + 10; nextYear += 1) {
    if (nextYear <= endYear) years.push(nextYear);
  }
  return years;
}

function wrapAroundDayIndex(index: number, days: string[]) {
  const length = days.length;
  const nextIndex = index >= length ? index - length : index;
  return days[nextIndex];
}

function MultiSelectDropdown({
  label,
  required,
  options,
  values,
  placeholder,
  onChange,
}: MultiSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const allValues = useMemo(() => options.map((option) => option.value), [options]);
  const selectedLabels = useMemo(
    () => options.filter((option) => values.includes(option.value)).map((option) => option.label),
    [options, values],
  );
  const allSelected = options.length > 0 && values.length === options.length;

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const toggleValue = (value: string) => {
    if (values.includes(value)) {
      onChange(values.filter((item) => item !== value));
      return;
    }
    onChange([...values, value]);
  };

  const toggleAll = () => {
    onChange(allSelected ? [] : allValues);
  };

  const triggerLabel = selectedLabels.length
    ? selectedLabels.length <= 2
      ? selectedLabels.join(", ")
      : `${selectedLabels.slice(0, 2).join(", ")} +${selectedLabels.length - 2}`
    : placeholder;

  return (
    <div className={`eod-field eod-multi-field ${isOpen ? "eod-multi-field-open" : ""}`} ref={rootRef}>
      <label className={`eod-multi-label ${required ? "eod-required" : ""}`}>{label}</label>
      <button type="button" className="eod-multi-trigger" onClick={() => setIsOpen((current) => !current)}>
        <span className={selectedLabels.length ? "" : "eod-multi-placeholder"}>{triggerLabel}</span>
        <span className={`eod-multi-caret ${isOpen ? "open" : ""}`}>▾</span>
      </button>
      {isOpen ? (
        <div className="eod-multi-panel">
          <label className="eod-multi-option eod-multi-option-sticky">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            <span>Select All</span>
          </label>
          <div className="eod-multi-list">
            {options.map((option) => (
              <label key={option.value} className={`eod-multi-option ${values.includes(option.value) ? "selected" : ""}`}>
                <input type="checkbox" checked={values.includes(option.value)} onChange={() => toggleValue(option.value)} />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ScoreDateField({ label, required, value, onChange }: ScoreDateFieldProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<CalendarView>(0);
  const [draftDate, setDraftDate] = useState<Date>(() => parseYmdDate(value) ?? parseYmdDate(todayYmd()) ?? new Date());

  useEffect(() => {
    if (!isOpen) {
      setDraftDate(parseYmdDate(value) ?? parseYmdDate(todayYmd()) ?? new Date());
      setView(0);
    }
  }, [isOpen, value]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const prevDates = useMemo(() => daysFromLastMonth(draftDate), [draftDate]);
  const currentDates = useMemo(() => daysFromThisMonth(draftDate), [draftDate]);
  const nextDates = useMemo(() => daysFromNextMonth(prevDates, currentDates), [currentDates, prevDates]);
  const decadeYears = useMemo(() => yearsForDecade(draftDate, CALENDAR_YEAR_RANGE), [draftDate]);

  const commitAndClose = (nextDate: Date) => {
    onChange(toYmdDate(nextDate));
    setIsOpen(false);
    setView(0);
  };

  const handlePrevNext = (delta: number) => {
    setDraftDate((current) => {
      const nextDate = cloneDate(current);

      if (view === 0) {
        nextDate.setMonth(nextDate.getMonth() + delta);
      } else if (view === 1) {
        nextDate.setFullYear(nextDate.getFullYear() + delta);
      } else {
        nextDate.setFullYear(nextDate.getFullYear() + delta * 10);
      }

      if (nextDate.getFullYear() > CALENDAR_YEAR_RANGE[1]) {
        nextDate.setFullYear(CALENDAR_YEAR_RANGE[1]);
      }

      if (nextDate.getFullYear() < CALENDAR_YEAR_RANGE[0]) {
        nextDate.setFullYear(CALENDAR_YEAR_RANGE[0]);
      }

      return pushToLastDay(current, nextDate);
    });
  };

  const isPrevVisible = (() => {
    if (view === 0) return !(draftDate.getFullYear() <= CALENDAR_YEAR_RANGE[0] && draftDate.getMonth() === 0);
    if (view === 1) return draftDate.getFullYear() > CALENDAR_YEAR_RANGE[0];
    return !decadeYears.includes(CALENDAR_YEAR_RANGE[0]);
  })();

  const isNextVisible = (() => {
    if (view === 0) return !(draftDate.getFullYear() >= CALENDAR_YEAR_RANGE[1] && draftDate.getMonth() === 11);
    if (view === 1) return draftDate.getFullYear() < CALENDAR_YEAR_RANGE[1];
    return !decadeYears.includes(CALENDAR_YEAR_RANGE[1]);
  })();

  const chooseDay = (day: number, monthDelta = 0) => {
    const baseDate = cloneDate(draftDate);
    const nextDate = new Date(baseDate.getFullYear(), baseDate.getMonth() + monthDelta, day);
    nextDate.setHours(0, 0, 0, 0);
    setDraftDate(nextDate);
    commitAndClose(nextDate);
  };

  return (
    <div className={`eod-field eod-date-field ${isOpen ? "eod-date-field-open" : ""}`} ref={rootRef}>
      <label className={required ? "eod-required" : ""}>{label}</label>
      <div className="eod-date-wrap">
        <button type="button" className="eod-date-trigger" onClick={() => setIsOpen((current) => !current)}>
          <span className={value ? "" : "eod-date-placeholder"}>{formatDisplayInputDate(value) || "Select score date"}</span>
          <span className="eod-date-icon" aria-hidden="true">
            <CalenderIcon className="size-5" />
          </span>
        </button>
        {isOpen ? (
          <>
            <button type="button" className="eod-calendar-overlay" aria-label="Close calendar" onClick={() => setIsOpen(false)} />
            <div className="eod-calendar-popover">
              <div className="eod-calendar-header">
                <div className={`eod-calendar-header-highlight eod-view-${view}`} />
                <div className="eod-calendar-header-outline" />
                <button type="button" className={`eod-calendar-nav prev ${isPrevVisible ? "" : "is-hidden"}`} onClick={() => handlePrevNext(-1)}>
                  {CALENDAR_PREV_NEXT_TITLES[view]}
                </button>
                <button type="button" className="eod-calendar-segment" onClick={() => setView(0)}>
                  {draftDate.getDate()}
                </button>
                <button type="button" className="eod-calendar-segment" onClick={() => setView(1)}>
                  {CALENDAR_MONTHS[draftDate.getMonth()].slice(0, 3)}
                </button>
                <button type="button" className="eod-calendar-segment" onClick={() => setView(2)}>
                  {draftDate.getFullYear()}
                </button>
                <button type="button" className={`eod-calendar-nav next ${isNextVisible ? "" : "is-hidden"}`} onClick={() => handlePrevNext(1)}>
                  {CALENDAR_PREV_NEXT_TITLES[view]}
                </button>
              </div>

              <div className="eod-calendar-panel">
                {view === 0 && (
                  <>
                    <div className="eod-calendar-weekdays">
                      {Array.from({ length: 7 }, (_, index) => {
                        const weekday = wrapAroundDayIndex(index + CALENDAR_WEEK_START, CALENDAR_DAYS);
                        return (
                          <div key={weekday} className="eod-calendar-cell dummy">
                            {weekday.slice(0, 2)}
                          </div>
                        );
                      })}
                    </div>
                    <div className="eod-calendar-grid">
                      {prevDates.map((day) => (
                        <button key={`prev-${day}`} type="button" className="eod-calendar-cell other-scope" onClick={() => chooseDay(day, -1)}>
                          <span className="number">{day}</span>
                        </button>
                      ))}
                      {currentDates.map((day) => (
                        <button
                          key={`current-${day}`}
                          type="button"
                          className={`eod-calendar-cell ${draftDate.getDate() === day ? "chosen" : ""}`}
                          onClick={() => chooseDay(day)}
                        >
                          <span className="number">{day}</span>
                        </button>
                      ))}
                      {nextDates.map((day) => (
                        <button key={`next-${day}`} type="button" className="eod-calendar-cell other-scope" onClick={() => chooseDay(day, 1)}>
                          <span className="number">{day}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {view === 1 && (
                  <div className="eod-calendar-months">
                    {CALENDAR_MONTHS.map((month, index) => (
                      <button
                        key={month}
                        type="button"
                        className={`eod-calendar-cell eod-calendar-month ${draftDate.getMonth() === index ? "chosen" : ""}`}
                        onClick={() => {
                          const nextDate = cloneDate(draftDate);
                          nextDate.setMonth(index);
                          setDraftDate(pushToLastDay(draftDate, nextDate));
                          setView(0);
                        }}
                      >
                        <span className="number">{month.slice(0, 3)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {view === 2 && (
                  <div className="eod-calendar-years">
                    {decadeYears.map((year) => (
                      <button
                        key={year}
                        type="button"
                        className={`eod-calendar-cell eod-calendar-year ${draftDate.getFullYear() === year ? "chosen" : ""}`}
                        onClick={() => {
                          const nextDate = cloneDate(draftDate);
                          nextDate.setFullYear(year);
                          setDraftDate(pushToLastDay(draftDate, nextDate));
                          setView(1);
                        }}
                      >
                        <span className="number">{year}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

const scopedStyles = scopeCss(
  `
  * { box-sizing: border-box; }

  .eod-page {
    min-height: 100vh;
    padding: 24px;
    background: var(--nx-surface);
    color: var(--nx-heading);
  }

  .eod-shell {
    display: grid;
    gap: 16px;
    border-radius: 14px;
    background: var(--nx-surface);
    padding: 4px 0 12px;
  }

  .eod-card {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 14px;
    background: var(--nx-card);
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }

  .eod-form-card {
    padding: 18px 18px 16px;
    overflow: visible;
    backdrop-filter: none;
  }

  .eod-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
  }

  .eod-title-wrap h3 {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--nx-heading);
  }

  .eod-title-wrap p {
    margin: 6px 0 0;
    color: var(--nx-body);
    font-size: 0.92rem;
  }

  .eod-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px;
    border-radius: 7px;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-surface);
    color: var(--nx-heading);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .eod-grid {
    display: grid;
    grid-template-columns: repeat(15, minmax(0, 1fr));
    gap: 14px;
    overflow: visible;
  }

  .eod-field {
    grid-column: span 3;
    min-width: 0;
  }

  .eod-field.eod-wide {
    grid-column: span 9;
  }

  .eod-field.eod-half {
    grid-column: span 3;
  }

  .eod-field.eod-small {
    grid-column: span 3;
  }

  .eod-field label {
    display: block;
    margin: 0 0 8px;
    font-size: 0.83rem;
    font-weight: 700;
    color: var(--nx-heading);
  }

  .eod-required::after {
    content: "*";
    color: var(--nx-primary);
    margin-left: 2px;
  }

  .eod-input,
  .eod-select,
  .eod-textarea {
    width: 100%;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 7px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 10px 12px;
    font-size: 0.95rem;
    outline: none;
    transition: border-color .2s ease, box-shadow .2s ease, background .2s ease;
  }

  .eod-select[multiple] {
    min-height: 128px;
    padding-right: 10px;
  }

  .eod-multi-label {
    display: block;
    margin: 0 0 8px;
    font-size: 0.83rem;
    font-weight: 700;
    color: var(--nx-heading);
  }

  .eod-multi-field {
    position: relative;
  }

  .eod-multi-field-open {
    z-index: 20;
  }

  .eod-multi-trigger {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    text-align: left;
    cursor: pointer;
    width: 100%;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 7px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 10px 12px;
    font-size: 0.95rem;
    line-height: 1.3;
    box-shadow: none;
    gap: 12px;
  }

  .eod-multi-placeholder {
    color: var(--nx-muted);
  }

  .eod-multi-trigger > span:first-child {
    flex: 1;
    min-width: 0;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    word-break: break-word;
  }

  .eod-multi-caret {
    font-size: 0.9rem;
    color: var(--nx-primary);
    transition: transform .18s ease;
    margin-left: 0;
    flex: 0 0 auto;
    align-self: center;
  }

  .eod-multi-caret.open {
    transform: rotate(180deg);
  }

  .eod-multi-panel {
    position: absolute;
    top: calc(100% - 1px);
    left: 0;
    right: 0;
    margin-top: 0;
    border: 0;
    border-top: 0;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-top: 0;
    border-radius: 0 0 7px 7px;
    background: var(--nx-card);
    box-shadow: 0 10px 24px rgba(15, 23, 42, 0.12);
    overflow: hidden;
    z-index: 8;
  }

  .eod-multi-field .eod-multi-option {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 8px 16px;
    font-size: 0.95rem;
    font-weight: 500;
    line-height: 1.2;
    color: var(--nx-heading);
    cursor: pointer;
    background: var(--nx-card);
  }

  .eod-multi-option.selected {
    background: var(--nx-surface);
  }

  .eod-multi-option:hover {
    background: var(--nx-surface);
  }

  .eod-multi-option.selected:hover {
    background: var(--nx-surface);
  }

  .eod-multi-option input {
    display: block;
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--nx-primary);
    cursor: pointer;
    transform: translateY(0);
  }

  .eod-multi-option span {
    flex: 1;
    color: var(--nx-heading);
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .eod-multi-option-sticky {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--nx-card);
  }

  .eod-multi-list {
    max-height: 270px;
    overflow: auto;
    background: var(--nx-card);
  }

  .eod-multi-list .eod-multi-option + .eod-multi-option {
    border-top: 0;
  }

  .eod-textarea {
    min-height: 110px;
    resize: vertical;
    line-height: 1.5;
  }

  .eod-input:focus,
  .eod-select:focus,
  .eod-textarea:focus {
    border-color: rgb(var(--nx-primary-rgb) / 0.45);
    box-shadow: 0 0 0 3px rgba(105, 187, 232, 0.18);
  }

  .eod-date-field,
  .eod-date-wrap {
    width: 100%;
  }

  .eod-date-wrap {
    position: relative;
  }

  .eod-date-field-open {
    z-index: 120;
  }

  .eod-date-trigger {
    width: 100%;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 7px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 10px 12px;
    padding-right: 44px;
    min-height: 42px;
    font-size: 0.95rem;
    text-align: left;
    cursor: pointer;
    transition: border-color .2s ease, box-shadow .2s ease, transform .2s ease;
    position: relative;
  }

  .eod-date-trigger:hover,
  .eod-date-trigger:focus {
    border-color: rgb(var(--nx-primary-rgb) / 0.45);
    box-shadow: 0 0 0 3px rgba(105, 187, 232, 0.18);
  }

  .eod-date-icon {
    position: absolute;
    right: 14px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--nx-body);
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .eod-date-placeholder {
    color: var(--nx-muted);
  }

  .eod-calendar-overlay {
    position: fixed;
    inset: 0;
    border: 0;
    background: transparent;
    cursor: default;
    z-index: 9990;
  }

  .eod-calendar-popover {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    width: 308px;
    max-width: min(308px, calc(100vw - 32px));
    z-index: 9991;
    font-family: inherit;
    overflow: hidden;
    border-radius: 14px;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-card);
    box-shadow: 0 16px 34px rgba(15, 23, 42, 0.16);
  }

  .eod-calendar-popover *,
  .eod-calendar-popover button {
    box-sizing: border-box;
    user-select: none;
    outline: none;
  }

  .eod-calendar-header {
    position: relative;
    display: flex;
    justify-content: space-between;
    background: var(--nx-primary);
    border-radius: 14px 14px 0 0;
    padding: 8px 10px;
    margin-bottom: 0;
  }

  .eod-calendar-header-highlight {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 63.3333px;
    height: calc(100% - 12px);
    background: rgba(255, 255, 255, 0.22);
    transition: left .2s ease;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2);
  }

  .eod-calendar-header-highlight.eod-view-0 {
    left: 59px;
    border-top-left-radius: 16px;
    border-bottom-left-radius: 16px;
  }

  .eod-calendar-header-highlight.eod-view-1 {
    left: 122.3333px;
  }

  .eod-calendar-header-highlight.eod-view-2 {
    left: 185.6666px;
    border-top-right-radius: 16px;
    border-bottom-right-radius: 16px;
  }

  .eod-calendar-header-outline {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 190px;
    height: calc(100% - 12px);
    transform: translate(-50%, -50%);
    border: 1px solid rgba(255, 255, 255, 0.28);
    border-radius: 16px;
  }

  .eod-calendar-nav,
  .eod-calendar-segment {
    position: relative;
    height: 44px;
    padding: 0;
    margin: 0;
    background: none;
    border: 0;
    color: #ffffff;
    cursor: pointer;
    z-index: 1;
  }

  .eod-calendar-nav {
    min-width: 44px;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.96;
    white-space: nowrap;
  }

  .eod-calendar-nav.prev {
    text-align: left;
    padding-left: 17.6px;
    margin-right: auto;
  }

  .eod-calendar-nav.next {
    text-align: right;
    padding-right: 17.6px;
    margin-left: auto;
  }

  .eod-calendar-nav::after {
    content: "";
    position: absolute;
    top: calc(50% - 6.5px);
    width: 11px;
    height: 11px;
    border-top: 2px solid var(--nx-border);
    border-right: 2px solid var(--nx-border);
  }

  .eod-calendar-nav.prev::after {
    left: 0;
    margin-left: 7.04px;
    transform: rotate(-135deg);
  }

  .eod-calendar-nav.next::after {
    right: 0;
    margin-right: 7.04px;
    transform: rotate(45deg);
  }

  .eod-calendar-nav.is-hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .eod-calendar-segment {
    width: 63.3333px;
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .eod-calendar-panel {
    border-radius: 0 0 18px 18px;
    overflow: hidden;
    background: linear-gradient(180deg, var(--nx-card) 0%, var(--nx-card) 100%);
  }

  .eod-calendar-weekdays {
    display: flex;
    flex-wrap: nowrap;
  }

  .eod-calendar-grid {
    display: flex;
    flex-wrap: wrap;
  }

  .eod-calendar-months,
  .eod-calendar-years {
    display: flex;
    flex-wrap: wrap;
  }

  .eod-calendar-cell {
    position: relative;
    font-size: 11px;
    background: var(--nx-card);
    border: 0;
    color: var(--nx-body);
    cursor: pointer;
    transition: background .16s ease, color .16s ease, transform .16s ease, box-shadow .16s ease;
  }

  .eod-calendar-cell:hover {
    background: var(--nx-surface);
    color: var(--nx-primary);
  }

  .eod-calendar-cell.dummy {
    background: linear-gradient(180deg, var(--nx-primary) 0%, var(--nx-primary-dark) 100%);
    color: #ffffff;
    cursor: default;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    height: 36px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .eod-calendar-cell.dummy:hover {
    background: #333333;
  }

  .eod-calendar-cell.chosen {
    background: linear-gradient(180deg, var(--nx-surface) 0%, var(--nx-surface-alt) 100%);
    border: 2px solid var(--nx-primary);
    font-weight: 700;
    color: var(--nx-primary);
    box-shadow: 0 8px 18px rgba(37, 99, 235, 0.18);
  }

  .eod-calendar-cell.other-scope {
    color: var(--nx-muted);
    background: var(--nx-card);
  }

  .eod-calendar-cell .number {
    position: relative;
    z-index: 1;
  }

  .eod-calendar-grid .eod-calendar-cell {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    margin: 0;
  }

  .eod-calendar-months .eod-calendar-cell {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .eod-calendar-years .eod-calendar-cell {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .eod-calendar-month {
    width: 25%;
    height: 72px;
    border-radius: 14px;
  }

  .eod-calendar-year {
    width: 20%;
    height: 58px;
    border-radius: 14px;
  }

  .eod-calendar-grid .eod-calendar-cell,
  .eod-calendar-month,
  .eod-calendar-year {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .eod-calendar-weekdays,
  .eod-calendar-grid,
  .eod-calendar-months,
  .eod-calendar-years {
    padding: 8px 10px 10px;
    gap: 0;
  }

  .eod-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
  }

  .eod-btn {
    border-radius: 7px;
    padding: 10px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    cursor: pointer;
    transition: background .16s ease, border-color .16s ease, color .16s ease, opacity .16s ease;
  }

  .eod-btn:hover:not(:disabled) {
    opacity: 0.96;
  }

  .eod-btn:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .eod-btn-secondary {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-card);
    color: var(--nx-heading);
  }

  .eod-btn-primary {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-primary);
    color: #ffffff;
  }

  .eod-error {
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: rgb(239 68 68 / 0.12);
    border: 1px solid rgb(239 68 68 / 0.35);
    color: #be123c;
    font-size: 0.92rem;
  }

  .eod-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    background: var(--nx-surface);
    color: var(--nx-heading);
    padding: 14px 18px;
    border-bottom: 1px solid var(--nx-border);
  }

  .eod-section-header h4 {
    margin: 0;
    font-size: 0.98rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .eod-section-header span {
    font-size: 0.84rem;
    color: var(--nx-body);
  }

  .eod-section-body {
    padding: 16px 18px 18px;
  }

  .eod-option-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 16px;
    margin-bottom: 16px;
    color: var(--nx-heading);
  }

  .eod-check,
  .eod-radio {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 0.9rem;
    color: var(--nx-heading);
  }

  .eod-radio-group {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .eod-summary-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 16px;
  }

  .eod-summary-card {
    border-radius: 10px;
    border: 1px solid var(--nx-border);
    background: var(--nx-card);
    padding: 15px 16px;
  }

  .eod-summary-card span {
    display: block;
    color: var(--nx-body);
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .eod-summary-card strong {
    display: block;
    margin-top: 8px;
    font-size: 1.06rem;
    color: var(--nx-heading);
  }

  .eod-toolbar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }

  .eod-toolbar-left,
  .eod-toolbar-right {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .eod-toolbar-badge {
    padding: 7px 12px;
    border-radius: 7px;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-surface);
    color: var(--nx-heading);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .eod-pill-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .eod-pill {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-card);
    color: var(--nx-heading);
    border-radius: 7px;
    padding: 6px 10px;
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
  }

  .eod-pill.active {
    background: var(--nx-primary);
    border-color: rgb(var(--nx-primary-rgb) / 0.45);
    color: #fff;
  }

  .eod-table-wrap {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 10px;
    overflow: hidden;
    position: relative;
    background: var(--nx-card);
  }

  .eod-table-scroll {
    overflow-x: auto;
  }

  .eod-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    min-width: 980px;
  }

  .eod-table thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--nx-surface);
    border-bottom: 1px solid var(--nx-border);
    color: var(--nx-heading);
    font-size: 0.82rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 13px 12px;
    white-space: nowrap;
  }

  .eod-table thead th button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 0;
  }

  .eod-table tbody td {
    border-bottom: 1px solid var(--nx-border);
    padding: 12px;
    font-size: 0.92rem;
    color: var(--nx-heading);
    vertical-align: middle;
    white-space: nowrap;
  }

  .eod-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .eod-table tbody tr.striped {
    background: var(--nx-card);
  }

  .eod-table tbody tr.hoverable:hover {
    background: var(--nx-surface);
  }

  .eod-table tbody tr.selected {
    background: var(--nx-surface);
  }

  .eod-table .right {
    text-align: right;
  }

  .eod-table .center {
    text-align: center;
  }

  .eod-selection-col {
    width: 52px;
  }

  .eod-empty {
    padding: 40px 20px;
    text-align: center;
    color: var(--nx-body);
    font-size: 0.94rem;
  }

  .eod-pagination {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-top: 14px;
    flex-wrap: wrap;
  }

  .eod-pagination-info {
    color: var(--nx-body);
    font-size: 0.86rem;
  }

  .eod-pagination-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .eod-mini-btn {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-card);
    color: var(--nx-heading);
    border-radius: 7px;
    padding: 8px 12px;
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;
  }

  .eod-loading {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--nx-card) 72%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    z-index: 2;
    color: var(--nx-primary);
    font-size: 0.95rem;
    font-weight: 700;
    backdrop-filter: blur(4px);
  }

  .eod-spinner {
    width: 18px;
    height: 18px;
    border-radius: 999px;
    border: 2px solid rgba(105, 187, 232, 0.24);
    border-top-color: var(--nx-primary);
    animation: eod-spin 0.8s linear infinite;
  }

  .eod-invest-summary-actions {
    margin-top: 12px;
    display: flex;
    justify-content: flex-end;
  }

  .eod-invest-modal {
    width: 100%;
    max-width: 560px;
    overflow-y: auto;
    border-radius: 14px;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-card);
    box-shadow: 0 12px 30px rgba(15, 23, 42, 0.12);
  }

  .eod-invest-modal-header {
    border-bottom: 1px solid var(--nx-border);
    background: var(--nx-surface);
    padding: 16px 20px;
  }

  .eod-invest-modal-header h4 {
    margin: 0;
    color: var(--nx-heading);
    font-size: 16px;
    font-weight: 700;
  }

  .eod-invest-modal-header p {
    margin: 4px 0 0;
    color: var(--nx-body);
    font-size: 12px;
  }

  .eod-invest-modal-body {
    padding: 20px;
  }

  .eod-invest-field {
    margin-bottom: 16px;
  }

  .eod-invest-field label {
    display: block;
    margin-bottom: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--nx-heading);
  }

  .eod-invest-hint {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--nx-body);
  }

  .eod-invest-modal-actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    padding-top: 4px;
  }

  @keyframes eod-spin {
    to { transform: rotate(360deg); }
  }

  .eod-formula-wrap {
    position: relative;
  }

  .eod-ac-dropdown {
    position: absolute;
    background: var(--nx-card);
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 8px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.15);
    z-index: 200;
    max-height: 210px;
    overflow-y: auto;
  }

  .eod-ac-item {
    padding: 10px 14px;
    font-size: 0.9rem;
    cursor: pointer;
    color: var(--nx-heading);
    border-bottom: 1px solid var(--nx-border);
    white-space: nowrap;
    transition: background .12s ease, color .12s ease;
  }

  .eod-ac-item:last-child {
    border-bottom: 0;
  }

  .eod-ac-item:hover,
  .eod-ac-item.active {
    background: var(--nx-surface);
    color: var(--nx-primary);
  }

  .eod-formula-error {
    margin-top: 6px;
    font-size: 0.82rem;
    color: #be123c;
    font-weight: 600;
  }

  @media (max-width: 1280px) {
    .eod-grid { grid-template-columns: repeat(12, minmax(0, 1fr)); }
    .eod-field { grid-column: span 4; }
    .eod-field.eod-wide { grid-column: span 12; }
    .eod-field.eod-half { grid-column: span 4; }
    .eod-field.eod-small { grid-column: span 4; }
  }

  @media (max-width: 900px) {
    .eod-page { padding: 16px; }
    .eod-topbar { flex-direction: column; align-items: flex-start; }
    .eod-field,
    .eod-field.eod-half,
    .eod-field.eod-small,
    .eod-field.eod-wide { grid-column: span 12; }
    .eod-summary-grid { grid-template-columns: 1fr; }
    .eod-actions { justify-content: stretch; flex-wrap: wrap; }
    .eod-btn { width: 100%; justify-content: center; }
  }
`,
  ".eod-page",
);

function ResultTable({
  title,
  subtitle,
  rows,
  columns,
  options,
  setOptions,
  selectedRows,
  setSelectedRows,
  visibleColumns,
  setVisibleColumns,
  pageSize,
  setPageSize,
  pageIndex,
  setPageIndex,
  sortState,
  setSortState,
  searchText,
  setSearchText,
}: {
  title: string;
  subtitle: string;
  rows: Record<string, unknown>[];
  columns: TableColumn[];
  options: TableOptions;
  setOptions: Dispatch<SetStateAction<TableOptions>>;
  selectedRows: string[];
  setSelectedRows: Dispatch<SetStateAction<string[]>>;
  visibleColumns: string[];
  setVisibleColumns: Dispatch<SetStateAction<string[]>>;
  pageSize: number;
  setPageSize: Dispatch<SetStateAction<number>>;
  pageIndex: number;
  setPageIndex: Dispatch<SetStateAction<number>>;
  sortState: SortState;
  setSortState: Dispatch<SetStateAction<SortState>>;
  searchText: string;
  setSearchText: Dispatch<SetStateAction<string>>;
}) {
  const deferredSearch = useDeferredValue(searchText);

  const filteredRows = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      Object.values(row).some((value) => getStringValue(value).toLowerCase().includes(query)),
    );
  }, [deferredSearch, rows]);

  const sortedRows = useMemo(() => {
    if (!sortState || !options.columnSortable) return filteredRows;
    const nextRows = [...filteredRows];
    nextRows.sort((left, right) => {
      const result = compareValues(left[sortState.key], right[sortState.key]);
      return sortState.direction === "asc" ? result : -result;
    });
    return nextRows;
  }, [filteredRows, options.columnSortable, sortState]);

  const totalPages = options.showPaginator ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const start = options.showPaginator ? safePageIndex * pageSize : 0;
  const paginatedRows = options.showPaginator ? sortedRows.slice(start, start + pageSize) : sortedRows;
  const allVisibleSelected = paginatedRows.length > 0 && paginatedRows.every((row) => selectedRows.includes(getRowId(row)));

  useEffect(() => {
    if (pageIndex !== safePageIndex) {
      setPageIndex(safePageIndex);
    }
  }, [pageIndex, safePageIndex, setPageIndex]);

  useEffect(() => {
    setPageIndex(0);
  }, [deferredSearch, pageSize, setPageIndex]);

  const renderedColumns = columns.filter((column) => visibleColumns.includes(column.key));

  const toggleSelection = (rowId: string) => {
    if (!options.rowSelectable) return;
    setSelectedRows((current) => {
      const alreadySelected = current.includes(rowId);
      if (options.multiSelectable) {
        return alreadySelected ? current.filter((item) => item !== rowId) : [...current, rowId];
      }
      return alreadySelected ? [] : [rowId];
    });
  };

  const toggleSelectAll = () => {
    if (!options.rowSelectable) return;
    const pageIds = paginatedRows.map((row) => getRowId(row));
    setSelectedRows((current) => {
      if (allVisibleSelected) {
        return current.filter((rowId) => !pageIds.includes(rowId));
      }
      const merged = new Set(options.multiSelectable ? current : []);
      pageIds.forEach((rowId) => merged.add(rowId));
      return Array.from(merged);
    });
  };

  const handleSort = (key: string) => {
    if (!options.columnSortable) return;
    setSortState((current) => {
      if (!current || current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  };

  const toggleColumn = (key: string) => {
    setVisibleColumns((current) => {
      if (current.includes(key)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== key);
      }
      return [...current, key];
    });
  };

  return (
    <section className="eod-card">
      <div className="eod-section-header">
        <h4>{title}</h4>
        <span>{subtitle}</span>
      </div>
      <div className="eod-section-body">
        <div className="eod-option-row">
          <label className="eod-check"><input type="checkbox" checked={options.rowSelectable} onChange={(event) => setOptions((current) => ({ ...current, rowSelectable: event.target.checked }))} /> Row Selectable</label>
          <label className="eod-check"><input type="checkbox" checked={options.hideRowSelectionCheckbox} onChange={(event) => setOptions((current) => ({ ...current, hideRowSelectionCheckbox: event.target.checked }))} /> Hide checkbox</label>
          <span className="eod-radio-group">
            <label className="eod-radio"><input type="radio" checked={!options.multiSelectable} onChange={() => setOptions((current) => ({ ...current, multiSelectable: false }))} /> Single Selectable</label>
            <label className="eod-radio"><input type="radio" checked={options.multiSelectable} onChange={() => setOptions((current) => ({ ...current, multiSelectable: true }))} /> Multiple Selectable</label>
          </span>
          <label className="eod-check"><input type="checkbox" checked={options.showToolbar} onChange={(event) => setOptions((current) => ({ ...current, showToolbar: event.target.checked }))} /> Show Toolbar</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnHideable} onChange={(event) => setOptions((current) => ({ ...current, columnHideable: event.target.checked }))} /> Column Hiding</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnSortable} onChange={(event) => setOptions((current) => ({ ...current, columnSortable: event.target.checked }))} /> Column Sorting</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnPinnable} onChange={(event) => setOptions((current) => ({ ...current, columnPinnable: event.target.checked }))} /> Column Pinning</label>
          <label className="eod-check"><input type="checkbox" checked={options.rowHover} onChange={(event) => setOptions((current) => ({ ...current, rowHover: event.target.checked }))} /> Hover</label>
          <label className="eod-check"><input type="checkbox" checked={options.rowStriped} onChange={(event) => setOptions((current) => ({ ...current, rowStriped: event.target.checked }))} /> Striped</label>
          <label className="eod-check"><input type="checkbox" checked={options.showPaginator} onChange={(event) => setOptions((current) => ({ ...current, showPaginator: event.target.checked }))} /> Show Paginator</label>
          <label className="eod-check"><input type="checkbox" checked={options.loadingStatus} onChange={(event) => setOptions((current) => ({ ...current, loadingStatus: event.target.checked }))} /> Loading Status</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnResizable} onChange={(event) => setOptions((current) => ({ ...current, columnResizable: event.target.checked }))} /> Column Resizable</label>
        </div>

        {options.showToolbar ? (
          <div className="eod-toolbar">
            <div className="eod-toolbar-left">
              <span className="eod-toolbar-badge">{rows.length} rows</span>
              <input className="eod-input" style={{ width: "240px" }} value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search symbol, sector, universe..." />
            </div>
            <div className="eod-toolbar-right">
              {options.columnHideable ? (
                <div className="eod-pill-wrap">
                  {columns.map((column) => (
                    <button key={column.key} type="button" className={`eod-pill ${visibleColumns.includes(column.key) ? "active" : ""}`} onClick={() => toggleColumn(column.key)}>
                      {column.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="eod-table-wrap">
          {options.loadingStatus ? (
            <div className="eod-loading">
              <span className="eod-spinner" />
              Loading rows...
            </div>
          ) : null}

          {filteredRows.length === 0 ? (
            <div className="eod-empty">No rows available for the current filters.</div>
          ) : (
            <div className="eod-table-scroll">
              <table className="eod-table">
                <thead>
                  <tr>
                    {options.rowSelectable && !options.hideRowSelectionCheckbox ? (
                      <th className="eod-selection-col center">
                        <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} />
                      </th>
                    ) : null}
                    {renderedColumns.map((column) => (
                      <th key={column.key} className={column.align === "right" ? "right" : column.align === "center" ? "center" : ""}>
                        <button type="button" onClick={() => handleSort(column.key)}>
                          {column.label}
                          {sortState?.key === column.key ? (sortState.direction === "asc" ? "↑" : "↓") : options.columnSortable ? "↕" : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.map((row, index) => {
                    const rowId = getRowId(row);
                    const selected = selectedRows.includes(rowId);
                    return (
                      <tr
                        key={rowId}
                        className={[
                          options.rowStriped && index % 2 === 1 ? "striped" : "",
                          options.rowHover ? "hoverable" : "",
                          selected ? "selected" : "",
                        ].join(" ")}
                        onClick={() => {
                          if (options.rowSelectable && options.hideRowSelectionCheckbox) {
                            toggleSelection(rowId);
                          }
                        }}
                      >
                        {options.rowSelectable && !options.hideRowSelectionCheckbox ? (
                          <td className="center">
                            <input type="checkbox" checked={selected} onChange={() => toggleSelection(rowId)} />
                          </td>
                        ) : null}
                        {renderedColumns.map((column) => (
                          <td key={column.key} className={column.align === "right" ? "right" : column.align === "center" ? "center" : ""}>
                            {column.formatter ? column.formatter(row[column.key], row) : getStringValue(row[column.key] ?? "—")}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {options.showPaginator && filteredRows.length > 0 ? (
          <div className="eod-pagination">
            <div className="eod-pagination-info">
              Showing {Math.min(start + 1, filteredRows.length)} to {Math.min(start + pageSize, filteredRows.length)} of {filteredRows.length} rows
            </div>
            <div className="eod-pagination-controls">
              <select className="eod-select" style={{ width: "92px", minWidth: "92px" }} value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}/page
                  </option>
                ))}
              </select>
              <button type="button" className="eod-mini-btn" disabled={safePageIndex === 0} onClick={() => setPageIndex((current) => Math.max(0, current - 1))}>
                Prev
              </button>
              <span className="eod-pagination-info">
                Page {safePageIndex + 1} / {totalPages}
              </span>
              <button type="button" className="eod-mini-btn" disabled={safePageIndex >= totalPages - 1} onClick={() => setPageIndex((current) => Math.min(totalPages - 1, current + 1))}>
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function getCaretPixelPos(ta: HTMLTextAreaElement, wrap: HTMLElement, pos: number) {
  const wrapRect = wrap.getBoundingClientRect();
  const taRect = ta.getBoundingClientRect();
  const cs = getComputedStyle(ta);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed",
    top: `${taRect.top}px`,
    left: `${taRect.left}px`,
    width: `${taRect.width}px`,
    height: `${taRect.height}px`,
    overflow: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    visibility: "hidden",
    pointerEvents: "none",
    fontFamily: cs.fontFamily,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    lineHeight: cs.lineHeight,
    letterSpacing: cs.letterSpacing,
    paddingTop: cs.paddingTop,
    paddingRight: cs.paddingRight,
    paddingBottom: cs.paddingBottom,
    paddingLeft: cs.paddingLeft,
    borderTopWidth: cs.borderTopWidth,
    borderRightWidth: cs.borderRightWidth,
    borderBottomWidth: cs.borderBottomWidth,
    borderLeftWidth: cs.borderLeftWidth,
    boxSizing: cs.boxSizing,
  });
  document.body.appendChild(mirror);
  mirror.textContent = ta.value.slice(0, pos);
  const caret = document.createElement("span");
  caret.textContent = "​";
  mirror.appendChild(caret);
  mirror.scrollTop = ta.scrollTop;
  const cr = caret.getBoundingClientRect();
  document.body.removeChild(mirror);
  return { top: cr.bottom - wrapRect.top, left: cr.left - wrapRect.left };
}

function FormulaInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [tokenRange, setTokenRange] = useState({ start: 0, end: 0 });
  const [formulaError, setFormulaError] = useState("");
  const [dropPos, setDropPos] = useState<{ top: number; left: number } | null>(null);
  const pendingCursor = useRef<number | null>(null);

  useEffect(() => {
    if (pendingCursor.current !== null && taRef.current) {
      taRef.current.setSelectionRange(pendingCursor.current, pendingCursor.current);
      pendingCursor.current = null;
    }
  });

  function getTokenAtCursor(text: string, pos: number) {
    const OPERATORS = "+-*/()";
    let start = pos;
    while (start > 0 && !OPERATORS.includes(text[start - 1])) start--;
    while (start < pos && text[start] === " ") start++;
    return { token: text.slice(start, pos), start, end: pos };
  }

  function refreshSuggestions(text: string, pos: number) {
    const { token, start, end } = getTokenAtCursor(text, pos);
    const q = token.trim().toLowerCase();
    const matches = q ? METRIC_ITEMS.filter((item) => item.toLowerCase().includes(q)) : [];
    setSuggestions(matches);
    setActiveIdx(0);
    setTokenRange({ start, end });
    if (matches.length > 0 && taRef.current && wrapRef.current) {
      setDropPos(getCaretPixelPos(taRef.current, wrapRef.current, pos));
    } else {
      setDropPos(null);
    }
  }

  function insertSuggestion(metric: string) {
    const before = value.slice(0, tokenRange.start);
    const after = value.slice(tokenRange.end);
    const next = before + metric + after;
    onChange(next);
    setFormulaError(validateFormula(next));
    setSuggestions([]);
    setDropPos(null);
    pendingCursor.current = tokenRange.start + metric.length;
    taRef.current?.focus();
  }

  return (
    <div className="eod-formula-wrap" ref={wrapRef}>
      <textarea
        ref={taRef}
        className="eod-textarea"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setFormulaError(validateFormula(e.target.value));
          refreshSuggestions(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={(e) => {
          if (suggestions.length === 0) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, suggestions.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertSuggestion(suggestions[activeIdx]); }
          else if (e.key === "Escape") { setSuggestions([]); setDropPos(null); }
        }}
        onFocus={(e) => refreshSuggestions(e.target.value, e.target.selectionStart ?? 0)}
        onClick={(e) => refreshSuggestions(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
        onBlur={() => setTimeout(() => { setSuggestions([]); setDropPos(null); }, 150)}
      />
      {suggestions.length > 0 && dropPos && (
        <div
          className="eod-ac-dropdown"
          style={{ top: `${dropPos.top}px`, left: `${dropPos.left}px`, width: "260px" }}
        >
          {suggestions.map((item, idx) => (
            <div
              key={item}
              className={`eod-ac-item${idx === activeIdx ? " active" : ""}`}
              onMouseDown={(e) => { e.preventDefault(); insertSuggestion(item); }}
            >
              {item}
            </div>
          ))}
        </div>
      )}
      {formulaError && <div className="eod-formula-error">{formulaError}</div>}
    </div>
  );
}

export default function EodScorePage() {
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [indexes, setIndexes] = useState<OptionItem[]>([]);
  const [sectors, setSectors] = useState<OptionItem[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [error, setError] = useState("");
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  const [investmentRows, setInvestmentRows] = useState<InvestmentRow[]>([]);
  const [summary, setSummary] = useState<CapitalSummary>({ total_capital: 0, used_capital: 0, remaining_capital: 0 });

  const [scoreTableOptions, setScoreTableOptions] = useState<TableOptions>(DEFAULT_TABLE_OPTIONS);
  const [investmentTableOptions, setInvestmentTableOptions] = useState<TableOptions>(DEFAULT_TABLE_OPTIONS);
  const [scoreSort, setScoreSort] = useState<SortState>(null);
  const [investmentSort, setInvestmentSort] = useState<SortState>(null);
  const [scorePageSize, setScorePageSize] = useState(15);
  const [investmentPageSize, setInvestmentPageSize] = useState(15);
  const [scorePageIndex, setScorePageIndex] = useState(0);
  const [investmentPageIndex, setInvestmentPageIndex] = useState(0);
  const [scoreSearchText, setScoreSearchText] = useState("");
  const [investmentSearchText, setInvestmentSearchText] = useState("");
  const [scoreSelectedRows, setScoreSelectedRows] = useState<string[]>([]);
  const [investmentSelectedRows, setInvestmentSelectedRows] = useState<string[]>([]);
  const [scoreVisibleColumns, setScoreVisibleColumns] = useState<string[]>(scoreColumns.map((column) => column.key));
  const [investmentVisibleColumns, setInvestmentVisibleColumns] = useState<string[]>(investmentColumns.map((column) => column.key));
  const [investModalOpen, setInvestModalOpen] = useState(false);
  const [investPortfolioOptions, setInvestPortfolioOptions] = useState<Array<{ value: string; label: string }>>([
    { value: "__new__", label: "Add New Portfolio" },
  ]);
  const [investPortfolioSelection, setInvestPortfolioSelection] = useState("__new__");
  const [investPortfolioName, setInvestPortfolioName] = useState("");
  const [investStrategyName, setInvestStrategyName] = useState("");
  const [investPortfolioLoading, setInvestPortfolioLoading] = useState(false);
  const [investBrokerOptions, setInvestBrokerOptions] = useState<InvestBrokerOption[]>([
    { value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true },
  ]);
  const [investSelectedBroker, setInvestSelectedBroker] = useState("paper_trade");
  const [investBrokerLoading, setInvestBrokerLoading] = useState(false);
  const [investLoading, setInvestLoading] = useState(false);

  useEffect(() => {
    let active = true;

    const loadMeta = async () => {
      try {
        setLoadingMeta(true);
        const [indexesResponse, sectorsResponse] = await Promise.all([
          fetch(`${SIGMA_API_BASE}/indexes`),
          fetch(`${SIGMA_API_BASE}/sectors`),
        ]);

        if (!indexesResponse.ok || !sectorsResponse.ok) {
          throw new Error("Scanner metadata fetch failed.");
        }

        const [indexJson, sectorJson] = await Promise.all([indexesResponse.json(), sectorsResponse.json()]);
        if (!active) return;

        setIndexes(Array.isArray(indexJson?.items) ? indexJson.items : Array.isArray(indexJson) ? indexJson : []);
        setSectors(Array.isArray(sectorJson?.items) ? sectorJson.items : Array.isArray(sectorJson) ? sectorJson : []);
      } catch (fetchError) {
        if (!active) return;
        setError(fetchError instanceof Error ? fetchError.message : "Unable to load scanner filters.");
      } finally {
        if (active) {
          setLoadingMeta(false);
        }
      }
    };

    loadMeta();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setScoreVisibleColumns(getVisibleColumns(scoreColumns, scoreRows).map((column) => column.key));
  }, [scoreRows]);

  useEffect(() => {
    setInvestmentVisibleColumns(getVisibleColumns(investmentColumns, investmentRows).map((column) => column.key));
  }, [investmentRows]);

  useEffect(() => {
    let active = true;
    if (!investModalOpen) return () => { active = false; };

    const loadPortfolios = async () => {
      try {
        setInvestPortfolioLoading(true);
        const response = await fetch(`${SIGMA_API_BASE}/get_portfolio`);
        const json = await response.json().catch(() => []);
        if (!response.ok) throw new Error("Failed to load portfolios.");
        if (!active) return;

        const rawItems: PortfolioOption[] = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : [];
        const items = rawItems
          .map((item) => {
            const value = String(item?._id || "").trim();
            const label = String(item?.name || "").trim();
            return value && label ? { value, label } : null;
          })
          .filter((item): item is { value: string; label: string } => !!item);

        const unique = Array.from(new Map(items.map((item) => [item.value, item])).values());
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio" }, ...unique]);
      } catch {
        if (!active) return;
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio" }]);
      } finally {
        if (active) setInvestPortfolioLoading(false);
      }
    };

    const loadBrokers = async () => {
      try {
        setInvestBrokerLoading(true);
        const response = await fetch(`${API_BASE}/broker-configurations?broker_type=live`);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error("Failed to load brokers.");
        if (!active) return;

        const liveOptions = (Array.isArray(json?.records) ? json.records : [])
          .filter((broker: BrokerRecord) => String(broker?.user_id || "") === INVEST_BROKER_USER_ID)
          .map((broker: BrokerRecord): InvestBrokerOption => {
            const brokerName = String(broker?.name || broker?.broker_name || "Broker").trim();
            const isLoggedIn = !!broker?.is_logged_in && !broker?.session_expired;
            return {
              value: String(broker?._id || ""),
              label: `${brokerName} (${isLoggedIn ? "Logged In" : "Not Logged In"})`,
              brokerType: "live",
              isLoggedIn,
            };
          })
          .filter((broker: InvestBrokerOption) => broker.value);

        setInvestBrokerOptions([
          { value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true },
          ...liveOptions,
        ]);
      } catch {
        if (!active) return;
        setInvestBrokerOptions([{ value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true }]);
      } finally {
        if (active) setInvestBrokerLoading(false);
      }
    };

    loadPortfolios();
    loadBrokers();
    return () => { active = false; };
  }, [investModalOpen]);

  useEffect(() => {
    if (investPortfolioSelection !== "__new__") {
      const selectedOption = investPortfolioOptions.find((option) => option.value === investPortfolioSelection);
      setInvestPortfolioName(selectedOption?.label || "");
    }
  }, [investPortfolioOptions, investPortfolioSelection]);

  useEffect(() => {
    if (!investBrokerOptions.some((option) => option.value === investSelectedBroker)) {
      setInvestSelectedBroker("paper_trade");
    }
  }, [investBrokerOptions, investSelectedBroker]);

  const handleFieldChange = (key: keyof FilterState, value: string | string[]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const handleScore = async () => {
    try {
      setScoreLoading(true);
      setError("");

      const totalCapital = Math.max(0, toFiniteNumber(filters.capital, 1_000_000));
      const topN = Math.max(1, toFiniteNumber(filters.topN, 12));
      const payload = {
        index_name: filters.indices,
        sectors: filters.sectors,
        min_price: toFiniteNumber(filters.minPrice, 0) <= 0 ? null : toFiniteNumber(filters.minPrice),
        max_price: toFiniteNumber(filters.maxPrice, 0) <= 0 ? null : toFiniteNumber(filters.maxPrice),
        top_n: topN,
        total_capital: totalCapital,
        score_date: filters.scoreDate || todayYmd(),
        formula: filters.formula || DEFAULT_FORMULA,
        score_model: filters.scoreModel || "current",
      };

      const response = await fetch(`${SIGMA_API_BASE}/eod_scoring`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await response.json();
      if (!response.ok || json?.status === "error") {
        throw new Error(getStringValue(json?.message || "Unable to fetch score results."));
      }

      const nextScoreRows = normalizeScoreRows(json?.stocks_scored);
      const generated = generateInvestmentPortfolio(nextScoreRows, totalCapital, topN);

      setScoreRows(nextScoreRows);
      setInvestmentRows(generated.portfolio);
      setSummary(generated.summary);
      setScoreSelectedRows([]);
      setInvestmentSelectedRows([]);
      setScorePageIndex(0);
      setInvestmentPageIndex(0);
    } catch (scoreError) {
      setError(scoreError instanceof Error ? scoreError.message : "Unable to fetch score results.");
    } finally {
      setScoreLoading(false);
    }
  };

  const handleInvest = async () => {
    const selectedPortfolio = investPortfolioOptions.find((option) => option.value === investPortfolioSelection);
    const portfolioName = investPortfolioSelection === "__new__" ? investPortfolioName.trim() : String(selectedPortfolio?.label || "").trim();
    const portfolioId = investPortfolioSelection === "__new__" ? "" : String(selectedPortfolio?.value || "").trim();
    const strategyName = investStrategyName.trim();
    const selectedBroker = investBrokerOptions.find((option) => option.value === investSelectedBroker);
    if (!portfolioName || !strategyName || !selectedBroker) return;
    try {
      setInvestLoading(true);
      const scoreDate = filters.scoreDate || todayYmd();
      const totalCapital = Math.max(0, toFiniteNumber(filters.capital, 1_000_000));
      const topN = Math.max(1, toFiniteNumber(filters.topN, 12));
      const payload = {
        portfolio_settings: {
          strategy_name: strategyName,
          portfolio_name: portfolioName,
          portfolio_id: portfolioId,
          starting_capital: totalCapital,
          entry_rank: topN,
          score_date: scoreDate,
          indexes: filters.indices,
          sectors: filters.sectors,
          formula: filters.formula || DEFAULT_FORMULA,
          score_model: filters.scoreModel || "current",
          broker: selectedBroker.brokerType === "live" ? selectedBroker.value : "",
          broker_id: selectedBroker.brokerType === "live" ? selectedBroker.value : "",
          broker_type: selectedBroker.brokerType,
          broker_name: selectedBroker.label,
        },
        invest_stock_data: investmentRows,
      };
      const response = await fetch(`${SIGMA_API_BASE}/save_portfolio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok || json?.status === "error") {
        throw new Error(getStringValue(json?.message || "Failed to save portfolio."));
      }
      setInvestModalOpen(false);
      setInvestPortfolioSelection("__new__");
      setInvestPortfolioName("");
      setInvestStrategyName("");
      setInvestSelectedBroker("paper_trade");
    } catch (investError) {
      setError(investError instanceof Error ? investError.message : "Failed to save portfolio.");
    } finally {
      setInvestLoading(false);
    }
  };

  const closeInvestModal = () => {
    if (investLoading) return;
    setInvestModalOpen(false);
    setInvestPortfolioSelection("__new__");
    setInvestPortfolioName("");
    setInvestStrategyName("");
    setInvestSelectedBroker("paper_trade");
  };

  const investModalCardStyle: React.CSSProperties = {
    width: "100%",
    maxWidth: "560px",
    overflowY: "auto",
    borderRadius: "14px",
    border: "1px solid rgb(var(--nx-primary-rgb) / 0.45)",
    background: "var(--nx-card)",
    boxShadow: "0 12px 30px rgba(15, 23, 42, 0.12)",
  };

  const investModalHeaderStyle: React.CSSProperties = {
    borderBottom: "1px solid var(--nx-border)",
    background: "var(--nx-surface)",
    padding: "16px 20px",
  };

  const investModalBodyStyle: React.CSSProperties = {
    padding: "20px",
  };

  const investFieldStyle: React.CSSProperties = {
    marginBottom: "16px",
  };

  const investLabelStyle: React.CSSProperties = {
    display: "block",
    marginBottom: "6px",
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--nx-heading)",
  };

  const investInputStyle: React.CSSProperties = {
    width: "100%",
    border: "1px solid rgb(var(--nx-primary-rgb) / 0.45)",
    borderRadius: "7px",
    background: "var(--nx-card)",
    color: "var(--nx-heading)",
    padding: "10px 12px",
    fontSize: "14px",
    outline: "none",
    boxSizing: "border-box",
  };

  const investHintStyle: React.CSSProperties = {
    margin: "6px 0 0",
    fontSize: "12px",
    color: "var(--nx-body)",
  };

  const investActionsStyle: React.CSSProperties = {
    display: "flex",
    gap: "10px",
    justifyContent: "flex-end",
    paddingTop: "4px",
  };

  const handleReset = () => {
    setFilters(DEFAULT_FILTERS);
    setError("");
    setScoreRows([]);
    setInvestmentRows([]);
    setSummary({ total_capital: 0, used_capital: 0, remaining_capital: 0 });
    setScoreSearchText("");
    setInvestmentSearchText("");
    setScoreSelectedRows([]);
    setInvestmentSelectedRows([]);
  };

  return (
    <>
      <PageMeta title="FinEdge Scanner | EOD Score" description="End of day scanner and score allocator" />
      <style>{scopedStyles}</style>

      <div className="eod-page">
        <PageBreadcrumb pageTitle="EOD Score" />

        <div className="eod-shell">
          <section className="eod-card eod-form-card">
            <div className="eod-topbar">
              <div className="eod-title-wrap">
                <h3>finEdge Scanner</h3>
                <p>Score shortlisted stocks, review capital allocation, and invest from the same workspace.</p>
              </div>
              <div className="eod-chip">
                <span>{loadingMeta ? "Loading filters..." : `${indexes.length} indices · ${sectors.length} sectors`}</span>
              </div>
            </div>

            <div className="eod-grid">
              <MultiSelectDropdown
                label="Index"
                required
                options={indexes}
                values={filters.indices}
                placeholder="Select Index"
                onChange={(values) => handleFieldChange("indices", values)}
              />

              <MultiSelectDropdown
                label="Sector"
                options={sectors}
                values={filters.sectors}
                placeholder="Select Sector"
                onChange={(values) => handleFieldChange("sectors", values)}
              />

              <div className="eod-field eod-small">
                <label className="eod-required">Min value</label>
                <input className="eod-input" type="number" value={filters.minPrice} onChange={(event) => handleFieldChange("minPrice", event.target.value)} />
              </div>

              <div className="eod-field eod-small">
                <label className="eod-required">Max value</label>
                <input className="eod-input" type="number" value={filters.maxPrice} onChange={(event) => handleFieldChange("maxPrice", event.target.value)} />
              </div>

              <ScoreDateField
                label="Score date"
                required
                value={filters.scoreDate}
                onChange={(nextValue) => handleFieldChange("scoreDate", nextValue)}
              />

              <div className="eod-field eod-half">
                <label>EOD Score Model</label>
                <select className="eod-input" value={filters.scoreModel} onChange={(event) => handleFieldChange("scoreModel", event.target.value)}>
                  <option value="current">Current EOD Score</option>
                  <option value="old">Old EOD Score</option>
                </select>
              </div>

              <div className="eod-field eod-wide">
                <label>Scoring Console</label>
                <FormulaInput value={filters.formula} onChange={(v) => handleFieldChange("formula", v)} />
              </div>

              <div className="eod-field eod-half">
                <label>Capital</label>
                <input className="eod-input" type="number" value={filters.capital} onChange={(event) => handleFieldChange("capital", event.target.value)} />
              </div>

              <div className="eod-field eod-half">
                <label>No of Stocks</label>
                <input className="eod-input" type="number" min="1" value={filters.topN} onChange={(event) => handleFieldChange("topN", event.target.value)} />
              </div>
            </div>

            <div className="eod-actions">
              <button type="button" className="eod-btn eod-btn-secondary" onClick={handleReset}>
                Cancel
              </button>
              <button type="button" className="eod-btn eod-btn-primary" onClick={handleScore} disabled={scoreLoading || loadingMeta}>
                {scoreLoading ? "Scoring..." : "Score"}
              </button>
            </div>

            {error ? <div className="eod-error">{error}</div> : null}
          </section>

          {investmentRows.length > 0 ? (
            <>
              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>CAPITAL SUMMARY</h4>
                  <span>Equal allocation overview</span>
                </div>
                <div className="eod-section-body">
                  <div className="eod-summary-grid">
                    <div className="eod-summary-card">
                      <span>Capital</span>
                      <strong>{formatCurrency(summary.total_capital)}</strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Used</span>
                      <strong>{formatCurrency(summary.used_capital)}</strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Remaining</span>
                      <strong>{formatCurrency(summary.remaining_capital)}</strong>
                    </div>
                  </div>
                  <div className="eod-invest-summary-actions">
                    <button type="button" className="eod-btn eod-btn-primary" onClick={() => setInvestModalOpen(true)}>
                      Invest Now
                    </button>
                  </div>
                </div>
              </section>

              <ResultTable
                title="EOD INVESTMENT RESULT"
                subtitle="Portfolio-ready picks"
                rows={investmentRows}
                columns={investmentColumns}
                options={investmentTableOptions}
                setOptions={setInvestmentTableOptions}
                selectedRows={investmentSelectedRows}
                setSelectedRows={setInvestmentSelectedRows}
                visibleColumns={investmentVisibleColumns}
                setVisibleColumns={setInvestmentVisibleColumns}
                pageSize={investmentPageSize}
                setPageSize={setInvestmentPageSize}
                pageIndex={investmentPageIndex}
                setPageIndex={setInvestmentPageIndex}
                sortState={investmentSort}
                setSortState={setInvestmentSort}
                searchText={investmentSearchText}
                setSearchText={setInvestmentSearchText}
              />
            </>
          ) : null}

          {scoreRows.length > 0 ? (
            <ResultTable
              title="EOD SCORE RESULT"
              subtitle="Raw score engine output"
              rows={scoreRows}
              columns={scoreColumns}
              options={scoreTableOptions}
              setOptions={setScoreTableOptions}
              selectedRows={scoreSelectedRows}
              setSelectedRows={setScoreSelectedRows}
              visibleColumns={scoreVisibleColumns}
              setVisibleColumns={setScoreVisibleColumns}
              pageSize={scorePageSize}
              setPageSize={setScorePageSize}
              pageIndex={scorePageIndex}
              setPageIndex={setScorePageIndex}
              sortState={scoreSort}
              setSortState={setScoreSort}
              searchText={scoreSearchText}
              setSearchText={setScoreSearchText}
            />
          ) : null}
        </div>
      </div>

      <Modal isOpen={investModalOpen} onClose={closeInvestModal} className="max-w-[560px] m-4">
        <div style={investModalCardStyle}>
          <div style={investModalHeaderStyle}>
            <h4 style={{ margin: 0, color: "var(--nx-heading)", fontSize: "16px", fontWeight: 700 }}>Invest Strategy</h4>
            <p style={{ margin: "4px 0 0", color: "var(--nx-body)", fontSize: "12px" }}>
              Portfolio will be created at prices for <strong style={{ color: "var(--nx-heading)" }}>{filters.scoreDate || todayYmd()}</strong>
            </p>
          </div>
          <div style={investModalBodyStyle}>
            <div style={investFieldStyle}>
              <label style={investLabelStyle}>Portfolio</label>
              <select
                style={investInputStyle}
                value={investPortfolioSelection}
                onChange={(event) => setInvestPortfolioSelection(event.target.value)}
                disabled={investPortfolioLoading}
              >
                {investPortfolioOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {investPortfolioLoading ? <p style={investHintStyle}>Loading portfolios...</p> : null}
            </div>
            {investPortfolioSelection === "__new__" ? (
              <div style={investFieldStyle}>
                <label style={investLabelStyle}>Portfolio Name</label>
                <input
                  type="text"
                  style={investInputStyle}
                  placeholder="Enter portfolio name"
                  value={investPortfolioName}
                  onChange={(event) => setInvestPortfolioName(event.target.value)}
                  autoFocus
                />
              </div>
            ) : null}
            <div style={investFieldStyle}>
              <label style={investLabelStyle}>Strategy Name</label>
              <input
                type="text"
                style={investInputStyle}
                placeholder="Enter strategy name"
                value={investStrategyName}
                onChange={(event) => setInvestStrategyName(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") handleInvest(); }}
                autoFocus={investPortfolioSelection !== "__new__"}
              />
            </div>
            <div style={investFieldStyle}>
              <label style={investLabelStyle}>Broker</label>
              <select
                style={investInputStyle}
                value={investSelectedBroker}
                onChange={(event) => setInvestSelectedBroker(event.target.value)}
                disabled={investBrokerLoading}
              >
                {investBrokerOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {investBrokerLoading ? (
                <p style={investHintStyle}>Loading broker list...</p>
              ) : null}
            </div>
            <div style={investActionsStyle}>
              <button type="button" className="eod-btn eod-btn-secondary" onClick={closeInvestModal}>
                Cancel
              </button>
              <button
                type="button"
                className="eod-btn eod-btn-primary"
                onClick={handleInvest}
                disabled={
                  investLoading ||
                  !(investPortfolioSelection === "__new__" ? investPortfolioName.trim() : String(investPortfolioOptions.find((option) => option.value === investPortfolioSelection)?.label || "").trim()) ||
                  !investStrategyName.trim() ||
                  !investSelectedBroker
                }
              >
                {investLoading ? "Saving..." : "Invest Now"}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
