import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { Modal } from "../ui/modal";
import { useAuth } from "../../context/AuthContext";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:8010/algo";

type ImportedStrategyPayload = {
  name?: string;
  strategy?: Record<string, unknown>;
  [key: string]: unknown;
};

type PortfolioItem = {
  id?: string | number;
  checked?: boolean;
  dte?: unknown;
  multiplier?: unknown;
  slippage?: unknown;
  weekdays?: unknown;
};

type PortfolioStrategyEntry = {
  name?: string;
  definition?: Record<string, unknown>;
  attributes?: Record<string, unknown>;
};

type PortfolioExportPayload = {
  version?: string;
  data?: {
    portfolio?: {
      name?: string;
      is_weekdays?: boolean;
      items?: PortfolioItem[];
    };
    strategies?: Record<string, PortfolioStrategyEntry>;
  };
};

const WEEKDAY_CODE_MAP: Record<string, string> = {
  monday: "M",
  tuesday: "T",
  wednesday: "W",
  thursday: "Th",
  friday: "F",
  // Crypto (Delta) portfolios trade weekends too — dropping these silently
  // disabled every Saturday/Sunday strategy on import.
  saturday: "Sa",
  sunday: "Su",
};

function normalizeWeekdays(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw as string[];
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, boolean>;
    return Object.entries(WEEKDAY_CODE_MAP)
      .filter(([key]) => obj[key])
      .map(([, code]) => code);
  }
  return ["M", "T", "W", "Th", "F"];
}

function isPortfolioExport(parsed: unknown): parsed is PortfolioExportPayload {
  const p = parsed as PortfolioExportPayload;
  return !!(
    p &&
    typeof p === "object" &&
    p.data &&
    typeof p.data === "object" &&
    p.data.portfolio &&
    typeof p.data.portfolio === "object" &&
    p.data.strategies &&
    typeof p.data.strategies === "object"
  );
}

export default function ImportAlgtstModal({
  isOpen,
  onClose,
  onImported,
}: {
  isOpen: boolean;
  onClose: () => void;
  onImported?: () => void;
}) {
  const { token } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusTone, setStatusTone] = useState<"info" | "success" | "error">("info");

  const resetState = () => {
    setIsDragging(false);
    setSelectedFileName("");
    setIsProcessing(false);
    setStatusMessage("");
    setStatusTone("info");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(() => {
    if (!isOpen) resetState();
  }, [isOpen]);

  const closeModal = () => {
    resetState();
    onClose();
  };

  const showStatus = (message: string, tone: "info" | "success" | "error") => {
    setStatusMessage(message);
    setStatusTone(tone);
  };

  const strategyNameExists = async (name: string) => {
    const response = await fetch(
      `${API_BASE}/strategy/check-name?name=${encodeURIComponent(name)}`
    );
    if (!response.ok) throw new Error("Unable to validate strategy name");
    const data = await response.json();
    return !!data?.exists;
  };

  const uniqueStrategyName = async (baseName: string) => {
    let candidate = baseName;
    let attempt = 1;
    while (await strategyNameExists(candidate)) {
      attempt += 1;
      candidate = `${baseName} (${attempt})`;
      if (attempt > 50) break;
    }
    return candidate;
  };

  const saveStrategy = async (payload: ImportedStrategyPayload) => {
    const response = await fetch(`${API_BASE}/strategy/save`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        typeof data?.detail === "string" ? data.detail : "Failed to save strategy"
      );
    }
    return data as { success: boolean; id: string; name: string };
  };

  const uniquePortfolioName = async (baseName: string) => {
    // saved_portfolios enforces uniqueness per-user server-side (409 on clash);
    // probe by attempting the save and retrying with a suffixed name on conflict.
    return baseName;
  };

  const savePortfolio = async (payload: Record<string, unknown>) => {
    let name = (payload.name as string) || "Imported Portfolio";
    let attempt = 1;
    for (;;) {
      const response = await fetch(`${API_BASE}/portfolio/save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...payload, name }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) return data;
      const detail = typeof data?.detail === "string" ? data.detail : "";
      if (response.status === 409 && /already exists/i.test(detail) && attempt <= 50) {
        attempt += 1;
        name = `${payload.name as string} (${attempt})`;
        continue;
      }
      throw new Error(detail || "Failed to create portfolio");
    }
  };

  const importPortfolio = async (parsed: PortfolioExportPayload) => {
    const portfolioName = (parsed.data?.portfolio?.name || "").trim() || "Imported Portfolio";
    const items = parsed.data?.portfolio?.items || [];
    const strategiesMap = parsed.data?.strategies || {};
    const isWeekdays = parsed.data?.portfolio?.is_weekdays;

    if (items.length === 0) {
      throw new Error("Portfolio file does not contain any strategies.");
    }

    const strategyIds: string[] = [];
    const strategyMeta: Array<Record<string, unknown>> = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const entry = strategiesMap[String(item.id)];
      if (!entry) continue;

      const baseName = (entry.name || "").trim() || `${portfolioName} Strategy ${i + 1}`;
      showStatus(`Saving strategy ${i + 1}/${items.length}: ${baseName}...`, "info");

      const finalName = await uniqueStrategyName(baseName);
      const saved = await saveStrategy({
        name: finalName,
        strategy: entry.definition || {},
        attributes: entry.attributes,
        source: "portfolio_import",
      });

      strategyIds.push(saved.id);
      strategyMeta.push({
        id: saved.id,
        checked: item.checked ?? true,
        dte: item.dte,
        qty_multiplier: item.multiplier,
        slippage: item.slippage,
        weekdays: normalizeWeekdays(item.weekdays),
      });
    }

    if (strategyIds.length === 0) {
      throw new Error("No valid strategies found inside the portfolio file.");
    }

    showStatus(`Creating portfolio "${portfolioName}"...`, "info");
    const uniqueName = await uniquePortfolioName(portfolioName);
    await savePortfolio({
      name: uniqueName,
      strategy_ids: strategyIds,
      strategies: strategyMeta,
      is_weekdays: isWeekdays,
    });

    showStatus(`Portfolio "${portfolioName}" imported successfully.`, "success");
    onImported?.();
    window.setTimeout(() => {
      closeModal();
    }, 1200);
  };

  const importSingleStrategy = async (parsed: ImportedStrategyPayload) => {
    const baseName =
      typeof parsed.name === "string" && parsed.name.trim()
        ? parsed.name.trim()
        : "Imported Strategy";

    showStatus("Saving strategy...", "info");
    const finalName = await uniqueStrategyName(baseName);
    await saveStrategy({ ...parsed, name: finalName });
    showStatus(`Strategy imported successfully as "${finalName}".`, "success");
    onImported?.();
    window.setTimeout(() => {
      closeModal();
    }, 1200);
  };

  const processFile = async (file: File | null) => {
    if (!file) return;

    const fileName = file.name || "";
    if (!/\.(algtst|algst)$/i.test(fileName)) {
      showStatus("Please upload a valid .algtst file.", "error");
      return;
    }

    setSelectedFileName(fileName);
    setIsProcessing(true);
    showStatus("Reading file...", "info");

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);

      if (isPortfolioExport(parsed)) {
        await importPortfolio(parsed);
      } else if (parsed && typeof parsed === "object" && parsed.strategy) {
        await importSingleStrategy(parsed as ImportedStrategyPayload);
      } else {
        throw new Error("Uploaded file does not contain a valid strategy or portfolio.");
      }
    } catch (error) {
      const message =
        error instanceof SyntaxError
          ? "Invalid .algtst file content."
          : error instanceof Error
            ? error.message
            : "Failed to import file.";
      showStatus(message, "error");
    } finally {
      setIsProcessing(false);
    }
  };

  const onFileInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    await processFile(event.target.files?.[0] ?? null);
  };

  const onDropFile = async (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    await processFile(event.dataTransfer.files?.[0] ?? null);
  };

  const statusClassName =
    statusTone === "error"
      ? "text-red-500"
      : statusTone === "success"
        ? "text-emerald-600"
        : "text-body";

  return (
    <Modal
      isOpen={isOpen}
      onClose={closeModal}
      className="m-4 max-w-[560px] p-0"
      showCloseButton={false}
    >
      <div className="rounded-[24px] bg-card">
        <div className="flex items-center justify-between px-8 pb-4 pt-7">
          <div>
            <h2 className="text-[32px] font-semibold leading-none text-heading">
              Import Algo Strategy
            </h2>
            <p className="mt-5 text-base text-body">
              Upload your <span className="font-semibold text-heading">.algtst</span>{" "}
              strategy file to create a new saved strategy.
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="self-start text-muted transition hover:text-muted"
            aria-label="Close import strategy modal"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              className="h-7 w-7"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="px-8 pb-8">
          <label
            onDragEnter={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setIsDragging(false);
            }}
            onDrop={onDropFile}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-[22px] border border-dashed px-6 py-14 text-center transition ${
              isDragging
                ? "border-primary bg-primary/5"
                : "border-border/90 bg-card hover:border-primary/45 hover:bg-surface-alt/60"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".algtst,.algst,application/json"
              className="hidden"
              onChange={onFileInputChange}
            />
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              className="h-12 w-12 text-heading"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.6}
                d="M12 16V4m0 0-4 4m4-4 4 4M5 19.25v.25A2.5 2.5 0 0 0 7.5 22h9a2.5 2.5 0 0 0 2.5-2.5v-.25"
              />
            </svg>
            <p className="mt-6 text-[17px] font-semibold text-heading">
              Drag and drop your .algtst file here
            </p>
            <p className="mt-3 text-base text-muted">
              or click to choose a file from your computer
            </p>
            {selectedFileName ? (
              <p className="mt-5 rounded-full bg-surface-alt px-3 py-1 text-sm font-medium text-body">
                {selectedFileName}
              </p>
            ) : null}
          </label>

          {statusMessage ? (
            <p className={`mt-4 text-sm ${statusClassName}`}>{statusMessage}</p>
          ) : null}

          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={closeModal}
              disabled={isProcessing}
              className="px-2 py-2 text-base text-muted transition hover:text-heading disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
