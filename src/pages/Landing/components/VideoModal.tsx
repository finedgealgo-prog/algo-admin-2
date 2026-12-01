import { useEffect, useState } from "react";

type Props = { url: string | null; onClose: () => void };

export default function VideoModal({ url, onClose }: Props) {
  const open = url !== null;
  // Keep the last URL while the close animation plays, then drop the iframe so playback stops
  const [shownUrl, setShownUrl] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setShownUrl(url);
      return;
    }
    const t = setTimeout(() => setShownUrl(null), 400);
    return () => clearTimeout(t);
  }, [open, url]);

  return (
    <div className={`video-modal ${open ? "open" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="video-box">
        <button className="video-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <div className="video-frame">
          {shownUrl ? (
            <iframe src={shownUrl} allow="autoplay; fullscreen" allowFullScreen title="Video" />
          ) : (
            shownUrl === "" && <p>Add your video embed URL to the play button in HeroSection.</p>
          )}
        </div>
      </div>
    </div>
  );
}
