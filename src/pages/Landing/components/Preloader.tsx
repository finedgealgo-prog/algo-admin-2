const LETTERS = ["N", "E", "X", "O", "R", "A"];

export default function Preloader({ done }: { done: boolean }) {
  return (
    <div id="preloader" className={done ? "done" : ""}>
      <div className="preloader-inner">
        <div className="spinner" />
        <div className="loader-text">
          {LETTERS.map((l, i) => (
            <span key={i} data-l={l}>
              {l}
            </span>
          ))}
        </div>
        <p>Loading</p>
      </div>
    </div>
  );
}
