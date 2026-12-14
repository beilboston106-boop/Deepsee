import { AudioLevels, AudioSliders } from './AudioSliders';
import { HudTelemetry } from '../engine/OceanWorldCanvas';
import { GamePhase } from '../world/simulation';

interface GameModalsProps {
  phase: GamePhase;
  audioLevels: AudioLevels;
  tvMode: boolean;
  onTvMode: (active: boolean) => void;
  onAudioChange: (levels: AudioLevels) => void;
  telemetry: HudTelemetry;
  onResume: () => void;
  onRestart: () => void;
  onContinueVoyage: () => void;
  onReturnTitle: () => void;
}

function formatRunDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function GameModals({
  phase,
  audioLevels,
  tvMode,
  onTvMode,
  onAudioChange,
  telemetry,
  onResume,
  onRestart,
  onContinueVoyage,
  onReturnTitle,
}: GameModalsProps) {
  if (phase === 'paused') {
    return (
      <div className="deepsee-pause" role="dialog" aria-modal="true" aria-label="Paused">
        <div className="deepsee-pause-menu">
          <h2>Paused</h2>
          <button type="button" className="deepsee-primary" data-gamepad-default onClick={onResume}>Resume</button>
          <details className="deepsee-settings">
            <summary>Settings</summary>
            <div className="deepsee-settings-options">
              <AudioSliders levels={audioLevels} onChange={onAudioChange} />
              <label className="deepsee-tv-option">
                <input type="checkbox" checked={tvMode} onChange={(event) => onTvMode(event.currentTarget.checked)} />
                TV mode
              </label>
              <button type="button" className="deepsee-secondary" onClick={onRestart}>Restart dive</button>
            </div>
          </details>
          <button type="button" className="deepsee-secondary" onClick={onReturnTitle}>Quit to title</button>
        </div>
      </div>
    );
  }

  if (phase === 'gameover') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#020812]/82"
        role="dialog"
        aria-label="Sunlit Surface Milestone"
      >
        <div className="w-full max-w-md rounded-xl border border-cyan-400/30 bg-[#05101f] p-6 shadow-2xl flex flex-col gap-5">
          <div>
            <div className="text-xs font-semibold text-cyan-300">
              Ocean Ascent Milestone
            </div>
            <h2 className="font-display text-2xl font-bold text-white mt-0.5">
              Sunlit Surface Reached!
            </h2>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              Your {telemetry.speciesName} rose into open sunlit waters of the {telemetry.oceanName}. Swim freely across any ocean basin on Earth or dive back into the abyss.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 font-mono-tabular">
            <div className="rounded-lg bg-[#08192e] p-3">
              <div className="text-[11px] text-slate-400">Journey Time</div>
              <div className="text-base font-bold text-white">
                {formatRunDuration(telemetry.elapsedRunSec)}
              </div>
            </div>
            <div className="rounded-lg bg-[#08192e] p-3">
              <div className="text-[11px] text-slate-400">Top Speed</div>
              <div className="text-base font-bold text-cyan-300">
                {Math.round(telemetry.topSpeedKmh)} km/h
              </div>
            </div>
            <div className="rounded-lg bg-[#08192e] p-3">
              <div className="text-[11px] text-slate-400">Distance</div>
              <div className="text-base font-bold text-white">
                {telemetry.distanceSwumKm.toFixed(1)} km
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onContinueVoyage}
              data-start="true"
              className="w-full py-2.5 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors"
            >
              Continue Global Exploration
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="w-full py-2.5 px-4 rounded-lg border border-slate-700 hover:border-cyan-400/50 text-slate-200 font-semibold text-sm transition-colors"
            >
              New Deep-Sea Ascent
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full py-2 px-4 rounded-lg text-slate-400 hover:text-white text-sm transition-colors"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
