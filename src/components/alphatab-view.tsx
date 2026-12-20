import * as alphaTab from "@coderline/alphatab";
import { useEffect, useRef, useState } from "react";

type AlphaTabViewProps = {
  tex: string;
  className?: string;
};

export function AlphaTabView({ tex, className }: AlphaTabViewProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    const api = new alphaTab.AlphaTabApi(element, {
      core: {
        fontDirectory: import.meta.env.BASE_URL + "font/",
      },
      player: {
        enablePlayer: true,
        enableCursor: true,
        enableElementHighlighting: true,
        soundFont: import.meta.env.BASE_URL + "soundfont/sonivox.sf2",
      },
      display: {
        scale: 0.92,
        layoutMode: alphaTab.LayoutMode.Page,
      },
    });

    apiRef.current = api;
    api.playerReady.on(() => setPlayerReady(true));
    api.playerStateChanged.on((event) => {
      setPlaying(event.state === alphaTab.synth.PlayerState.Playing);
    });
    api.renderFinished.on(() => setRenderError(null));
    api.error.on((event) => {
      setRenderError(event.message || "alphaTab could not render this score.");
    });

    return () => {
      api.destroy();
      apiRef.current = null;
      setPlayerReady(false);
      setPlaying(false);
    };
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    setRenderError(null);
    try {
      api.tex(tex);
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : String(error));
    }
  }, [tex]);

  return (
    <div className={className}>
      <div className="score-engine-toolbar">
        <div className="score-engine-brand">
          <span className="engine-led" />
          <span>ALPHATAB RENDER ENGINE</span>
        </div>
        <div className="score-engine-actions">
          <span className="engine-status">
            {renderError ? "Render warning" : playerReady ? "Audio ready" : "Loading engine"}
          </span>
          <button
            type="button"
            className="icon-button engine-play"
            disabled={!playerReady || Boolean(renderError)}
            onClick={() => apiRef.current?.playPause()}
            aria-label={playing ? "Pause playback" : "Play score"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? <PauseGlyph /> : <PlayGlyph />}
          </button>
        </div>
      </div>
      {renderError ? (
        <div className="render-error" role="status">
          <strong>Notation preview unavailable</strong>
          <span>{renderError}</span>
        </div>
      ) : (
        <div className="alpha-tab-scroll">
          <div ref={elementRef} className="alpha-tab-surface" />
        </div>
      )}
    </div>
  );
}

function PlayGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5 3.3v9.4L12.2 8 5 3.3Z" fill="currentColor" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.2 3.2h2.8v9.6H4.2zM9 3.2h2.8v9.6H9z" fill="currentColor" />
    </svg>
  );
}
