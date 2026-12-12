// CryptoBacktestTabs.tsx
// Crypto → Strategy Backtest, for every user: our strategies, our old strategies and the CryptoX
// strategies are backtested separately (same screen, different data), and Compare puts FinEdge
// and CryptoX side by side.
import { useCallback, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import CryptoBacktest from "./CryptoBacktest";
import CryptoBacktestCompare from "./CryptoBacktestCompare";
import CryptoManualSync from "./CryptoManualSync";

const TABS = [
  { id: "own", label: "FinEdge Strategies" },
  { id: "old", label: "Old Strategies" },
  { id: "cryptox", label: "CryptoX Strategies" },
  { id: "compare", label: "Compare" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function CryptoBacktestTabs() {
  const [tab, setTab] = useState<TabId>("own");
  // a tab is mounted on first visit and then only hidden, so its backtest result stays
  const [visited, setVisited] = useState<TabId[]>(["own"]);
  // bumped after a manual sync so every tab reloads from the database
  const [dataVersion, setDataVersion] = useState(0);
  const onSynced = useCallback(() => setDataVersion((v) => v + 1), []);
  const open = (id: TabId) => {
    setTab(id);
    setVisited((v) => (v.includes(id) ? v : [...v, id]));
  };

  return (
    <>
      <PageMeta title="Crypto Strategy Backtest" description="Crypto algo backtest result" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 font-body">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">Strategy Backtest</h1>
        <div role="tablist" className="inline-flex flex-wrap rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => open(t.id)}
              className={`rounded-full px-4 py-1.5 transition ${tab === t.id ? "bg-primary text-white shadow-sm" : "text-body hover:text-primary"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <CryptoManualSync onSynced={onSynced} />
      {visited.map((id) => (
        <div key={`${id}-${dataVersion}`} hidden={tab !== id}>
          {id === "compare" ? <CryptoBacktestCompare /> : <CryptoBacktest source={id} hideTitle />}
        </div>
      ))}
    </>
  );
}
