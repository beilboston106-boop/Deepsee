import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Eye,
  Fish,
  Glasses,
  Globe,
  Maximize2,
  Minimize2,
  Pause,
  Radio,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import {
  HudTelemetry,
  OceanWorldCanvas,
  WorldEngineHandle,
} from './engine/OceanWorldCanvas';
import { MARINE_SPECIES, MarineSpecies } from './world/species';
import { formatEta, formatLatLon, OCEAN_LANDMARKS } from './world/earthOcean';
import {
  CameraMode,
  createInitialPlayerState,
  GameMode,
  GamePhase,
} from './world/simulation';
import { WorldMapModal } from './components/WorldMapModal';
import { SpeciesModal } from './components/SpeciesModal';
import { GameModals } from './components/GameModals';
import { LoadingScreen } from './components/LoadingScreen';

const EXPLORE_ORIGINS = OCEAN_LANDMARKS;
const WARP_SCALES = [
  { label: '1x', value: 1 },
  { label: '100x', value: 100 },
  { label: '2.5kx', value: 2500 },
  { label: '15kx', value: 15000 },
];

function tryEnterFullscreen(): void {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (ua && !ua.isActive) return;
  const el = document.documentElement;
  if (el && typeof el.requestFullscreen === 'function') {
    el.requestFullscreen().catch(() => {});
  }
}

export default function App() {
  const autostart = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1',
    [],
  );

  // Default to Sailfish or Oceanic Free-Diver; user can pick any animal or Free-Diver from the start
  const [selectedSpecies, setSelectedSpecies] = useState<MarineSpecies>(MARINE_SPECIES[1]);
  const [selectedOrigin, setSelectedOrigin] = useState(EXPLORE_ORIGINS[0]);
  const [phase, setPhase] = useState<GamePhase>(autostart ? 'playing' : 'title');
  const [pendingMode, setPendingMode] = useState<GameMode>('voyage');
  const [cameraMode, setCameraMode] = useState<CameraMode>('third');
  const [muted, setMuted] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [speciesModalOpen, setSpeciesModalOpen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [vrSupported, setVrSupported] = useState(false);
  const [vrActive, setVrActive] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const engineRef = useRef<WorldEngineHandle | null>(null);
  const autoFsAttemptedRef = useRef(false);

  const initialSim = useMemo(
    () =>
      createInitialPlayerState(
        MARINE_SPECIES[1],
        EXPLORE_ORIGINS[0].lat,
        EXPLORE_ORIGINS[0].lon,
        35,
        'voyage',
      ),
    [],
  );

  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    speciesId: initialSim.species.id,
    speciesName: initialSim.species.name,
    lat: initialSim.lat,
    lon: initialSim.lon,
    depthM: initialSim.depthM,
    seafloorDepthM: EXPLORE_ORIGINS[0].seafloorDepthM,
    oceanName: 'North Pacific Ocean',
    currentName: 'Calm Drift',
    zoneLabel: 'Sunlit Zone',
    temperatureC: 21.4,
    speedKmh: 0,
    speedKnots: 0,
    headingDeg: 0,
    stamina: 100,
    pressureIntegrity: 100,
    hasBreached: true,
    elapsedRunSec: 0,
    distanceSwumKm: 0,
    topSpeedKmh: 0,
    timeScale: 1,
    waypointName: null,
    waypointDistanceKm: null,
    waypointBearingDeg: null,
    hitLandWarning: false,
    nearbyLandmark: EXPLORE_ORIGINS[0].name,
    outcome: 'none',
    boostActive: false,
  });

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Automatic Fullscreen on first user interaction (zero console warnings on initial mount)
  useEffect(() => {
    const syncFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);

    const onFirstGesture = (ev: Event) => {
      if (autoFsAttemptedRef.current || !ev.isTrusted) return;
      autoFsAttemptedRef.current = true;
      if (!autostart) {
        tryEnterFullscreen();
      }
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture);

    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, [autostart]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      tryEnterFullscreen();
    }
  }, []);

  const toggleCameraMode = useCallback(() => {
    setCameraMode((prev) => {
      const next: CameraMode = prev === 'third' ? 'first' : 'third';
      showToast(next === 'first' ? 'First-Person View' : 'Third-Person View');
      return next;
    });
  }, [showToast]);

  const handleToggleVR = useCallback(async () => {
    if (!engineRef.current) return;
    const active = await engineRef.current.toggleVR();
    if (!active && !vrActive) {
      showToast(
        vrSupported
          ? 'Unable to open WebXR VR session'
          : 'No VR headset detected — connect a WebXR headset to swim in VR',
      );
    }
  }, [vrActive, vrSupported, showToast]);

  const startGame = useCallback(
    (mode: GameMode, overrideSpecies?: MarineSpecies) => {
      tryEnterFullscreen();
      const sp = overrideSpecies || selectedSpecies;
      const depth = mode === 'escape' ? selectedOrigin.spawnDepthM : Math.min(45, Math.round(selectedOrigin.seafloorDepthM * 0.25));
      engineRef.current?.resetRun(sp, selectedOrigin.lat, selectedOrigin.lon, depth, mode);
      setPendingMode(mode);
      setPhase('loading');
      setMapOpen(false);
      setSpeciesModalOpen(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [selectedSpecies, selectedOrigin],
  );

  const handleLoadingComplete = useCallback(() => {
    setPhase('playing');
  }, []);

  // Global keyboard shortcuts (Title Enter, Pause Esc/P, Map M, Species Tab, View V, Swim Stroke B, Sonar F, HUD H)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'title') {
        if (e.code === 'Enter' && !speciesModalOpen && !mapOpen) {
          e.preventDefault();
          startGame('voyage');
        } else if (e.code === 'KeyV') {
          toggleCameraMode();
        }
        return;
      }

      if (phase === 'loading') {
        if (e.code === 'KeyV') {
          toggleCameraMode();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (mapOpen) {
          setMapOpen(false);
          return;
        }
        if (speciesModalOpen) {
          setSpeciesModalOpen(false);
          return;
        }
        if (phase === 'playing') {
          setPhase('paused');
        } else if (phase === 'paused') {
          setPhase('playing');
        }
        return;
      }

      if (phase === 'playing') {
        if (e.code === 'KeyM') {
          setMapOpen((v) => !v);
        } else if (e.code === 'Tab') {
          e.preventDefault();
          setSpeciesModalOpen((v) => !v);
        } else if (e.code === 'KeyV') {
          toggleCameraMode();
        } else if (e.code === 'KeyF') {
          engineRef.current?.triggerSonarPing();
        } else if (e.code === 'KeyB') {
          engineRef.current?.triggerSwimStroke();
        } else if (e.code === 'KeyH') {
          setHudHidden((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, mapOpen, speciesModalOpen, startGame, toggleCameraMode]);

  const handleSpeciesSwitch = useCallback(
    (sp: MarineSpecies) => {
      setSelectedSpecies(sp);
      engineRef.current?.switchSpecies(sp);
      showToast(`Exploring as ${sp.name} (${sp.burstSpeedKmh} km/h max)`);
    },
    [showToast],
  );

  const handleOriginChange = (lmId: string) => {
    const found = EXPLORE_ORIGINS.find((l) => l.id === lmId);
    if (!found) return;
    setSelectedOrigin(found);
    engineRef.current?.resetRun(
      selectedSpecies,
      found.lat,
      found.lon,
      Math.min(45, Math.round(found.seafloorDepthM * 0.25)),
      'voyage',
    );
  };

  const handleBreachEvent = useCallback((snap: HudTelemetry) => {
    setTelemetry(snap);
    setPhase('gameover');
  }, []);

  const handleCrushedEvent = useCallback((_snap: HudTelemetry) => {
    // Pure exploration experience never triggers crush failure
  }, []);

  const handleLandmarkDiscovered = useCallback(
    (name: string) => {
      showToast(`Discovered ${name}`);
    },
    [showToast],
  );

  const activeSpecies = useMemo(
    () => MARINE_SPECIES.find((s) => s.id === telemetry.speciesId) || selectedSpecies,
    [telemetry.speciesId, selectedSpecies],
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#020812]">
      {/* Isolated Full-Bleed 3D WebGL + WebXR Viewport */}
      <OceanWorldCanvas
        phase={phase}
        cameraMode={cameraMode}
        initialSim={initialSim}
        muted={muted}
        onTelemetry={setTelemetry}
        onBreachEvent={handleBreachEvent}
        onCrushedEvent={handleCrushedEvent}
        onLandmarkDiscovered={handleLandmarkDiscovered}
        onVRStatusChange={(supported, active) => {
          setVrSupported(supported);
          setVrActive(active);
        }}
        engineRef={engineRef}
      />

      {/* TITLE SCREEN OVERLAY (No bottom bar blocking ocean/fish) */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-20 pointer-events-none flex items-start justify-between p-4 sm:p-6 md:p-10">
          {/* Left-Side Explorer Configurator & Species Roster */}
          <div className="max-w-xl pointer-events-auto flex flex-col gap-4 rounded-2xl bg-[#020812]/84 border border-cyan-400/20 p-5 md:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <svg
                  viewBox="0 0 64 64"
                  className="w-11 h-11 shrink-0"
                  aria-hidden="true"
                >
                  <circle
                    cx="32"
                    cy="32"
                    r="29"
                    fill="#05182e"
                    stroke="#38bdf8"
                    strokeWidth="2.5"
                  />
                  <path
                    d="M14 34 C22 22, 38 18, 52 30 C42 36, 30 40, 14 34 Z"
                    fill="#38bdf8"
                  />
                  <path d="M16 34 L8 25 L11 34 L8 43 Z" fill="#7dd3fc" />
                  <path d="M28 24 L34 11 L40 24 Z" fill="#0284c7" />
                  <circle cx="43" cy="29" r="2" fill="#020812" />
                </svg>
                <div>
                  <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-white leading-none">
                    ABYSSAL RUN
                  </h1>
                  <p className="text-xs md:text-sm text-cyan-200/90 mt-1">
                    Explore Earth’s real oceans as any marine animal or diver—at authentic speeds, in 1st-person, 3rd-person, or VR.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleVR}
                  data-testid="vr-toggle-btn"
                  aria-label="Toggle VR Mode"
                  title="Enter WebXR VR Mode"
                  className="px-2.5 py-2 rounded-lg bg-[#071629] border border-cyan-400/25 hover:border-cyan-300 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Glasses className="w-4 h-4 text-cyan-300" />
                  <span>{vrActive ? 'Exit VR' : 'VR'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label="Toggle Fullscreen"
                  data-testid="fullscreen-btn"
                  className="p-2 rounded-lg bg-[#071629] border border-cyan-400/25 hover:border-cyan-300 text-cyan-200 transition-colors"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Interactive Character Selection Roster (Marine Animals + Oceanic Free-Diver) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="font-medium">Choose Explorer (Animal or Swimmer)</span>
                <span className="text-cyan-300 font-mono-tabular">
                  {selectedSpecies.category}
                </span>
              </div>
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[192px] overflow-y-auto pr-1"
                role="listbox"
                aria-label="Choose Explorer"
              >
                {MARINE_SPECIES.map((sp) => {
                  const isSelected = sp.id === selectedSpecies.id;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setSelectedSpecies(sp);
                        engineRef.current?.switchSpecies(sp);
                      }}
                      className={`text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-cyan-400 bg-cyan-500/18 text-white'
                          : 'border-slate-800 bg-[#061324]/90 text-slate-300 hover:border-cyan-400/45 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                          style={{ backgroundColor: sp.primaryColor }}
                        />
                        <span className="text-xs font-semibold truncate">{sp.name}</span>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-cyan-300 shrink-0">
                        {sp.burstSpeedKmh} km/h
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Origin & Camera Perspective Pickers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="title-origin-select"
                  className="text-xs font-medium text-slate-300"
                >
                  Ocean Destination
                </label>
                <select
                  id="title-origin-select"
                  value={selectedOrigin.id}
                  onChange={(e) => handleOriginChange(e.target.value)}
                  className="w-full rounded-lg border border-cyan-400/25 bg-[#071629] px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
                >
                  {EXPLORE_ORIGINS.map((lm) => (
                    <option key={lm.id} value={lm.id}>
                      {lm.name} ({lm.region})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-300">
                  Camera Perspective
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#071629] border border-cyan-400/25">
                  <button
                    type="button"
                    onClick={() => setCameraMode('third')}
                    className={`py-1.5 px-2 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                      cameraMode === 'third'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    3rd Person
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraMode('first')}
                    className={`py-1.5 px-2 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                      cameraMode === 'first'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    1st Person
                  </button>
                </div>
              </div>
            </div>

            {/* Active Explorer Biological Readout */}
            <div className="rounded-lg bg-[#061324] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs font-mono-tabular">
              <div>
                <div className="text-slate-400">Top Speed</div>
                <div className="text-cyan-300 font-bold text-sm">
                  {selectedSpecies.burstSpeedKmh} km/h
                </div>
              </div>
              <div>
                <div className="text-slate-400">Habitat Range</div>
                <div className="text-white font-bold text-sm">
                  0 – {selectedSpecies.maxSafeDepthM.toLocaleString()} m
                </div>
              </div>
              <div>
                <div className="text-slate-400">Length</div>
                <div className="text-white font-bold text-sm">
                  {selectedSpecies.lengthM} m
                </div>
              </div>
            </div>

            {/* Primary & Secondary Launch Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              <button
                type="button"
                data-start="true"
                onClick={() => startGame('voyage')}
                className="px-5 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm md:text-base transition-colors whitespace-nowrap shrink-0"
              >
                Begin Ocean Exploration
              </button>
              <button
                type="button"
                onClick={() => startGame('escape')}
                className="px-4 py-2.5 rounded-xl border border-cyan-400/35 hover:bg-cyan-400/10 text-cyan-100 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
              >
                Deep-Sea Ascent Journey
              </button>
            </div>

            <div className="text-[11px] text-slate-400 leading-relaxed pt-0.5 border-t border-slate-800/80">
              WASD / Arrows Swim · Space / C Rise &amp; Dive · Shift Surge · B Stroke · V 1st/3rd View · M World Map · H Hide HUD
            </div>
          </div>
        </div>
      )}

      {/* FIFA-STYLE LIVE 3D WALKOUT INTRO OVERLAY */}
      <LoadingScreen
        open={phase === 'loading'}
        mode={pendingMode}
        species={selectedSpecies}
        originName={selectedOrigin.name}
        originDepthM={selectedOrigin.spawnDepthM}
        cameraMode={cameraMode}
        onToggleCameraMode={toggleCameraMode}
        onComplete={handleLoadingComplete}
      />

      {/* UNOBSTRUCTED PLAYING HUD OVERLAY (Top Perimeter Only — Zero Bottom Bar!) */}
      {phase === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none">
          <div className="flex flex-col-reverse sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 p-3 sm:p-4">
            {/* Top-Left Corner Cluster: Depth, Ocean, Coordinates, Speed & Warp */}
            {!hudHidden ? (
              <div className="flex flex-col gap-1 sm:gap-1.5 hud-text-shadow min-w-0">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span
                    data-testid="hud-depth"
                    className="font-mono-tabular text-2xl sm:text-3xl md:text-4xl font-bold text-white hud-stroke-title leading-none"
                  >
                    {telemetry.depthM <= 0
                      ? 'SURFACE'
                      : `${Math.round(telemetry.depthM).toLocaleString()} m`}
                  </span>
                  <span className="text-[11px] sm:text-xs font-semibold text-cyan-300">
                    {telemetry.zoneLabel}
                  </span>
                </div>

                <div className="text-[11px] sm:text-xs text-slate-100 font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="whitespace-nowrap">{telemetry.oceanName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-cyan-200 whitespace-nowrap">
                    {formatLatLon(telemetry.lat, telemetry.lon)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular text-slate-200">
                  <span className="whitespace-nowrap">
                    <strong data-testid="hud-speed" className="text-cyan-300 text-sm">
                      {Math.round(telemetry.speedKmh)}
                    </strong>{' '}
                    km/h ({telemetry.speedKnots.toFixed(1)} kn)
                  </span>
                  <span className="hidden sm:inline text-slate-300">
                    {telemetry.currentName} · {telemetry.temperatureC}°C
                  </span>
                </div>

                {/* Compact Time Warp Strip cleanly tucked in top-left */}
                <div className="pointer-events-auto flex items-center gap-1 w-fit bg-[#04101f]/82 border border-cyan-400/20 p-0.5 rounded-lg mt-0.5">
                  {WARP_SCALES.map((ws) => (
                    <button
                      key={ws.value}
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        engineRef.current?.setTimeScale(ws.value);
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono-tabular font-semibold transition-colors whitespace-nowrap ${
                        telemetry.timeScale === ws.value
                          ? 'bg-cyan-400 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {ws.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div />
            )}

            {/* Top-Right Compact Utility Controls + Active Waypoint */}
            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
              <div className="pointer-events-auto flex flex-wrap justify-between sm:justify-end items-center gap-1.5">
                {!hudHidden && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        toggleCameraMode();
                      }}
                      aria-label="Toggle First or Third Person Camera"
                      data-testid="camera-toggle-btn"
                      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                        cameraMode === 'first'
                          ? 'bg-cyan-400/20 border-cyan-300 text-cyan-200'
                          : 'bg-[#04101f]/85 border-cyan-400/25 hover:border-cyan-300 text-slate-200'
                      }`}
                    >
                      <Eye className="w-4 h-4 text-cyan-300" />
                      <span className="hidden lg:inline">
                        {cameraMode === 'first' ? '1st Person [V]' : '3rd Person [V]'}
                      </span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        engineRef.current?.triggerSwimStroke();
                      }}
                      aria-label="Swim Stroke Surge"
                      title="Swim Stroke [B]"
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-xs font-semibold text-cyan-100 transition-colors whitespace-nowrap"
                    >
                      <Waves className="w-4 h-4 text-cyan-300" />
                      <span className="hidden xl:inline">Stroke [B]</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        handleToggleVR();
                      }}
                      aria-label="Toggle VR Mode"
                      data-testid="vr-toggle-btn"
                      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                        vrActive
                          ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                          : 'bg-[#04101f]/85 border-cyan-400/25 hover:border-cyan-300 text-cyan-100'
                      }`}
                    >
                      <Glasses className="w-4 h-4" />
                      <span className="hidden md:inline">{vrActive ? 'Exit VR' : 'VR'}</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setMapOpen(true);
                      }}
                      aria-label="Open World Ocean Map"
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-xs font-semibold text-cyan-100 transition-colors whitespace-nowrap"
                    >
                      <Globe className="w-4 h-4 text-cyan-300" />
                      <span className="hidden sm:inline">Map [M]</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        setSpeciesModalOpen(true);
                      }}
                      aria-label="Switch Explorer Species"
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      <Fish className="w-4 h-4 text-cyan-300" />
                      <span className="hidden md:inline">{telemetry.speciesName}</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        engineRef.current?.triggerSonarPing();
                      }}
                      aria-label="Emit Sonar Ping"
                      title="Sonar Ping [F]"
                      className="p-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-cyan-200 transition-colors"
                    >
                      <Radio className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    toggleFullscreen();
                  }}
                  aria-label="Toggle Fullscreen"
                  data-testid="fullscreen-btn"
                  className="p-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-slate-200 transition-colors"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setMuted((m) => !m);
                  }}
                  aria-label={muted ? 'Unmute Music & Ocean Audio' : 'Mute Music & Ocean Audio'}
                  className="p-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-slate-200 transition-colors"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setPhase('paused');
                  }}
                  aria-label="Pause Exploration"
                  className="p-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 hover:border-cyan-300 text-slate-200 transition-colors"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>

              {/* Active Waypoint Compass Strip */}
              {!hudHidden && telemetry.waypointName && telemetry.waypointDistanceKm !== null && (
                <div className="px-3.5 py-2 rounded-lg bg-[#04101f]/85 border border-cyan-400/25 text-xs flex items-center gap-2.5">
                  <Compass className="w-4 h-4 text-yellow-300 shrink-0" />
                  <div className="font-mono-tabular">
                    <div className="text-white font-semibold truncate max-w-[160px] sm:max-w-[180px]">
                      {telemetry.waypointName}
                    </div>
                    <div className="text-[11px] text-cyan-300">
                      {Math.round(telemetry.waypointDistanceKm).toLocaleString()} km ·{' '}
                      {Math.round(telemetry.waypointBearingDeg || 0)}° · ETA{' '}
                      {formatEta(telemetry.waypointDistanceKm, activeSpecies.burstSpeedKmh)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center-Top Alerts (Shoreline or Landmark Discovery) */}
          {(telemetry.hitLandWarning || toastMsg) && (
            <div className="absolute top-20 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-lg bg-[#04101f]/90 border border-cyan-400/35 text-xs font-semibold text-cyan-100 shadow-lg whitespace-nowrap">
              {telemetry.hitLandWarning
                ? 'Continental Coastline Ahead — Gliding Along Shelf'
                : toastMsg}
            </div>
          )}
        </div>
      )}

      {/* REAL-WORLD OCEAN MAP MODAL */}
      <WorldMapModal
        open={mapOpen}
        playerLat={telemetry.lat}
        playerLon={telemetry.lon}
        headingDeg={telemetry.headingDeg}
        activeSpecies={activeSpecies}
        waypointName={telemetry.waypointName}
        onClose={() => setMapOpen(false)}
        onSetWaypoint={(id, lat, lon, name) => {
          engineRef.current?.setWaypoint(id, lat, lon, name);
          showToast(`Course plotted: ${name}`);
        }}
        onTeleport={(lat, lon, depthM) => {
          engineRef.current?.teleportTo(lat, lon, depthM);
          showToast(`Arrived at ${formatLatLon(lat, lon)}`);
        }}
      />

      {/* EXPLORER SWITCHER MODAL */}
      <SpeciesModal
        open={speciesModalOpen}
        activeSpeciesId={telemetry.speciesId}
        onSelect={handleSpeciesSwitch}
        onClose={() => setSpeciesModalOpen(false)}
      />

      {/* PAUSE & MILESTONE MODALS */}
      <GameModals
        phase={phase}
        telemetry={telemetry}
        onResume={() => setPhase('playing')}
        onRestart={() => startGame('voyage')}
        onContinueVoyage={() => {
          engineRef.current?.teleportTo(telemetry.lat, telemetry.lon, 12);
          setPhase('playing');
          showToast('Global Ocean Exploration active — open Map [M] to chart anywhere!');
        }}
        onReturnTitle={() => setPhase('title')}
      />
    </div>
  );
}
