import { useEffect, useMemo, useState } from "react";

// BTC / ETH day strip (AlgoTest Positions, under the top menu): one compact row of
// symbol · price · today's change (like the NIFTY ticker line). Data: algo-2_0's /algo/mtm/historical-data — BTCUSD / ETHUSD are its spot
// tokens (1-minute candles from the option-chain collector, gaps filled from Delta's public
// candles), the same feed the MTM graph's index overlay uses. "Today" starts at 00:00 IST.
const ALGO2_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const REFRESH_MS = 30_000;
const COINS = ["BTCUSD", "ETHUSD"] as const;

interface Candles { timestamp: string[]; open: number[]; high: number[]; low: number[]; close: number[] }

// 00:00 IST today, as the API's UTC "YYYY-MM-DDTHH:MM"
function istDayStartUtc(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * 3600 * 1000;
  return new Date(midnightIst).toISOString().slice(0, 16);
}

const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CryptoDayTicker() {
  const [data, setData] = useState<Record<string, Candles>>({});
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const start = istDayStartUtc();
        const end = new Date().toISOString().slice(0, 16);
        const res = await fetch(`${ALGO2_BASE}/algo/mtm/historical-data?tokens=${COINS.join(",")}&start_dt=${start}&end_dt=${end}`);
        if (!res.ok) throw new Error(String(res.status));
        const body: Record<string, Candles> = await res.json();
        if (cancelled) return;
        setData(body);
        setUpdatedAt(new Date());
        setError(false);
      } catch {
        if (!cancelled) setError(true);
      }
    };
    load();
    const t = window.setInterval(load, REFRESH_MS);
    return () => { cancelled = true; window.clearInterval(t); };
  }, []);

  const rows = useMemo(() => COINS.map(token => {
    const s = data[token];
    if (!s?.close?.length) return { token, ready: false as const };
    const open = s.open[0], price = s.close[s.close.length - 1];
    const change = price - open;
    return { token, ready: true as const, price, change, pct: open ? (change / open) * 100 : 0 };
  }), [data]);

  return (
    // Hanging sign: pulled up to touch the top menu (cancels the layout's top padding),
    // a chain at each corner holds the board, 75% of the screen wide (CSS: .nx-hang* in index.css)
    <div className="nx-hang -mt-4 mb-5 flex justify-center md:-mt-6">
      <div className="nx-hang-swing">
        <span aria-hidden className="nx-chain left" />
        <span aria-hidden className="nx-chain right" />
    <div className="nx-board flex flex-wrap items-center justify-center gap-x-6 gap-y-1 whitespace-nowrap px-8 py-2.5 text-[13px]"
      title={`Day change since 00:00 IST${updatedAt ? ` · updated ${updatedAt.toLocaleTimeString()}` : ""}`}>
      {rows.map((r, i) => (
        <span key={r.token} className="flex items-center gap-2">
          {i > 0 && <span className="mr-2 h-3.5 w-px bg-border" />}
          <span className="font-semibold text-heading">{r.token}</span>
          {r.ready ? (
            <>
              <span className="font-semibold tabular-nums text-heading">{fmt(r.price)}</span>
              <span className={`font-medium tabular-nums ${r.change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
                {r.change >= 0 ? "+" : ""}{fmt(r.change)} ({r.change >= 0 ? "+" : ""}{r.pct.toFixed(2)}%)
              </span>
            </>
          ) : (
            <span className="text-muted">{error ? "unavailable" : "—"}</span>
          )}
        </span>
      ))}
    </div>
      </div>
    </div>
  );
}
