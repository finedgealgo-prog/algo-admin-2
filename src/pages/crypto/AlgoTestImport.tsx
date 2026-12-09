// AlgoTestImport.tsx
// ──────────────────
// "AlgoTest import" button of Portfolio Settings (Crypto → Strategy → Top performers result).
// The ticked strategies become AlgoTest strategies (entry time + weekday + qty) and are mapped into an
// AlgoTest portfolio: one picked from the user's portfolio list, or a new one. A strategy already sent
// once is re-used (the server remembers its AlgoTest id), never created twice.
import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../components/ui/modal";
import { authFetch } from "../../utils/authGuard";
import type { StrategyRow } from "./CryptoBacktest";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const BASE = `${ALGO2}/crypto/strategy-scan/algotest`;

type Portfolio = { _id: string; name: string; count: number };
type Mapped = Record<string, { strategy_id: string; portfolios: { id: string; name: string }[] }>;
type Result = { portfolio_id: string; portfolio_name: string; created: number; reused: number; count: number };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await authFetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { detail?: string }).detail || `HTTP ${r.status}`);
  return body as T;
}

export default function AlgoTestImport({ rows }: { rows: StrategyRow[] }) {
  const picks = useMemo(() => rows.filter((r) => r.checked && r.multiplier > 0), [rows]);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Portfolio[] | null>(null);
  const [account, setAccount] = useState("");
  const [mapped, setMapped] = useState<Mapped>({});
  const [target, setTarget] = useState<string>(""); // portfolio id, or "new"
  const [newName, setNewName] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Result | null>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setDone(null);
    setList(null);
    call<{ portfolios: Portfolio[]; account: string }>(`${BASE}/portfolios`)
      .then((d) => {
        setList(d.portfolios);
        setAccount(d.account);
      })
      .catch((e) => setError((e as Error).message));
    call<{ mapped: Mapped }>(`${BASE}/mapped`).then((d) => setMapped(d.mapped)).catch(() => undefined);
  }, [open]);

  const shown = (list ?? []).filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const reused = picks.filter((r) => mapped[r.id]).length;

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await call<Result>(`${BASE}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: picks.map((r) => ({ pick_id: r.id, multiplier: r.multiplier })),
          portfolio_id: target === "new" ? null : target,
          new_name: target === "new" ? newName.trim() : null,
        }),
      });
      setDone(res);
      call<{ mapped: Mapped }>(`${BASE}/mapped`).then((d) => setMapped(d.mapped)).catch(() => undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={!picks.length}
        onClick={() => setOpen(true)}
        className="rounded-md border border-primary bg-primary px-4 py-2 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        title={picks.length ? "Create these strategies on AlgoTest and map them into a portfolio" : "Tick at least one strategy"}
      >
        AlgoTest import ({picks.length})
      </button>
      <Modal isOpen={open} onClose={() => !busy && setOpen(false)} className="m-4 max-w-3xl p-6 sm:p-8">
        <h2 className="pr-12 text-xl font-semibold text-heading">Import to AlgoTest</h2>
        <p className="mt-1 text-[13px] text-muted">
          AlgoTest account {account || "…"} · {picks.length} ticked strateg{picks.length === 1 ? "y" : "ies"}, each on its own weekday with its qty.
          {reused > 0 && ` ${reused} already on AlgoTest will be re-used, the rest are created.`}
        </p>

        {done ? (
          <div className="mt-5 rounded-lg border border-green-500/40 bg-green-500/10 p-4 text-[14px] text-heading">
            <b>Done.</b> {done.count} strateg{done.count === 1 ? "y" : "ies"} mapped to portfolio <b>{done.portfolio_name}</b> ({done.created} created, {done.reused} re-used).
            <div className="mt-3 flex gap-2">
              <a href={`https://algotest.in/portfolio/edit/${done.portfolio_id}`} target="_blank" rel="noreferrer" className="rounded-md border border-primary px-3 py-1.5 text-[13px] font-semibold text-primary">
                Open on AlgoTest
              </a>
              <button type="button" className="rounded-md border border-border px-3 py-1.5 text-[13px] font-semibold text-body" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 max-h-40 overflow-y-auto rounded-lg border border-border p-2">
              {picks.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 px-1 py-1 text-[12px]">
                  <span className="truncate text-heading" title={r.name}>{r.name}</span>
                  <span className="shrink-0 text-muted">
                    qty {r.multiplier}
                    {mapped[r.id] && <span className="ml-2 rounded bg-primary/10 px-1.5 text-primary">on AlgoTest</span>}
                  </span>
                </div>
              ))}
            </div>

            <h3 className="mt-5 text-[13px] font-bold uppercase tracking-wide text-body">Portfolio</h3>
            <label className={`mt-2 flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-[14px] ${target === "new" ? "border-primary bg-primary/5" : "border-border"}`}>
              <input type="radio" checked={target === "new"} onChange={() => setTarget("new")} />
              <span className="font-semibold text-heading">New portfolio</span>
              {target === "new" && (
                <input
                  autoFocus
                  className="ml-2 flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-sm text-heading focus:outline-none"
                  placeholder="Portfolio name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              )}
            </label>
            <input
              className="mt-3 w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none"
              placeholder={`Search ${list?.length ?? ""} portfolios`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-border">
              {list === null && !error && <p className="p-3 text-sm text-muted">Loading your AlgoTest portfolios…</p>}
              {list !== null && !shown.length && <p className="p-3 text-sm text-muted">No portfolio matches.</p>}
              {shown.map((p) => (
                <label key={p._id} className={`flex cursor-pointer items-center gap-2 border-b border-border px-3 py-2 text-[13px] last:border-b-0 ${target === p._id ? "bg-primary/10" : "hover:bg-surface-alt"}`}>
                  <input type="radio" checked={target === p._id} onChange={() => setTarget(p._id)} />
                  <span className="flex-1 truncate text-heading">{p.name}</span>
                  <span className="text-[11px] text-muted">{p.count} strateg{p.count === 1 ? "y" : "ies"}</span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted">
              An existing portfolio keeps its own strategies; these are added (or updated, if already in it). The portfolio is set to run on weekdays.
            </p>

            {error && <p className="mt-3 text-sm font-medium text-red-500">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} className="rounded-md border border-border px-4 py-2 text-sm font-semibold text-body" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !picks.length || !target || (target === "new" && !newName.trim())}
                onClick={() => void run()}
                className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? "Importing…" : "Import"}
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
