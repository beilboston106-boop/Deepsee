import { useEffect, useState } from 'react';
import { Eye, Play } from 'lucide-react';
import { MarineSpecies, kmhToKnots } from '../world/species';
import { CameraMode, GameMode } from '../world/simulation';

interface LoadingScreenProps {
  open: boolean;
  mode: GameMode;
  species: MarineSpecies;
  originName: string;
  originDepthM: number;
  cameraMode: CameraMode;
  onToggleCameraMode: () => void;
  onComplete: () => void;
}

const INTRO_DURATION_SEC = 10;

export function LoadingScreen({
  open,
  mode,
  species,
  originName,
  originDepthM,
  cameraMode,
  onToggleCameraMode,
  onComplete,
}: LoadingScreenProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!open) {
      setElapsedSec(0);
      return;
    }

    setElapsedSec(0);
    const start = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const sec = Math.max(0, (now - start) / 1000);
      if (sec >= INTRO_DURATION_SEC) {
        setElapsedSec(INTRO_DURATION_SEC);
        onComplete();
        return;
      }
      setElapsedSec(sec);
      rafId = requestAnimationFrame(step);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') {
        e.preventDefault();
        onComplete();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    rafId = requestAnimationFrame(step);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      cancelAnimationFrame(rafId);
    };
  }, [open, onComplete]);

  if (!open) return null;

  const remainingSec = Math.max(1, Math.ceil(INTRO_DURATION_SEC - elapsedSec));
  const cameraCutLabel =
    elapsedSec < 3.4
      ? 'Oceanic Canopy Flyover'
      : elapsedSec < 6.8
        ? 'Pelagic Tracking Shot'
        : 'Deploying Explorer View';

  return (
    <div
      className="fixed inset-0 z-30 pointer-events-none flex items-start justify-between p-4 sm:p-6 md:p-8 select-none"
      role="region"
      aria-label="Live Ocean Intro Sequence"
      data-testid="loading-screen"
    >
      {/* FIFA-Style Top-Left Broadcast Nameplate — Leaves Center & Bottom 100% Open */}
      <div className="max-w-md rounded-xl bg-[#030d1d]/78 border border-cyan-400/25 px-4 py-3 shadow-xl">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-cyan-300 tracking-wide">
          <span>{mode === 'voyage' ? 'Global Ocean Exploration' : 'Deep-Sea Ascent Journey'}</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-300">{cameraCutLabel}</span>
        </div>
        <h2 className="font-display text-xl md:text-3xl font-extrabold text-white mt-0.5 leading-tight">
          {species.name}
        </h2>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-300 mt-1 font-mono-tabular">
          <span className="italic font-sans text-slate-200">{species.scientificName}</span>
          <span aria-hidden="true">·</span>
          <span className="text-cyan-300 font-semibold">
            {species.burstSpeedKmh} km/h ({kmhToKnots(species.burstSpeedKmh).toFixed(1)} kn)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {originName} ({mode === 'escape' ? `${originDepthM.toLocaleString()} m` : 'Pelagic Shelf'})
          </span>
        </div>
      </div>

      {/* Top-Right Compact Intro Controls */}
      <div className="pointer-events-auto flex items-center gap-2 shrink-0">
        <span
          className="hidden sm:inline-block px-2.5 py-2 rounded-lg bg-[#030d1d]/78 border border-cyan-400/20 text-xs font-mono-tabular text-cyan-200"
          data-testid="loading-countdown"
        >
          {remainingSec}s
        </span>
        <button
          type="button"
          onClick={onToggleCameraMode}
          aria-label="Toggle Camera Perspective"
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#030d1d]/84 border border-cyan-400/30 hover:border-cyan-300 text-xs font-semibold text-cyan-100 transition-colors whitespace-nowrap"
        >
          <Eye className="w-4 h-4 text-cyan-300" />
          <span className="hidden md:inline">
            {cameraMode === 'first' ? '1st Person' : '3rd Person'}
          </span>
        </button>
        <button
          type="button"
          onClick={onComplete}
          data-testid="skip-loading-btn"
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Enter Ocean</span>
        </button>
      </div>
    </div>
  );
}
