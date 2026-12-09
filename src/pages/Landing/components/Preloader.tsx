import type React from "react";

const LETTERS = "FinEdgeAlgo".split("");

export default function Preloader({ done }: { done: boolean }) {
  return (
    <div id="lp-loader" className={done ? "done" : ""}>
      <div className="loader-inner">
        <div className="loader-ring" />
        <div className="loader-word">
          {LETTERS.map((l, i) => (
            <span key={i} data-l={l} style={{ "--d": `${i * 0.12}s` } as React.CSSProperties}>
              {l}
            </span>
          ))}
        </div>
        <p>Loading</p>
      </div>
    </div>
  );
}
