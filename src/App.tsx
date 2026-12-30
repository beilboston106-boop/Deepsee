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
import { MARINE_SPECIES, MarineSpecies, SPECIES_BY_ID } from './world/species';
import { CORAL_REEF_SITE, HUMPBACK_SITE, formatEta, formatLatLon, OCEAN_LANDMARKS } from './world/earthOcean';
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
import { DiveControls } from './components/DiveControls';
import { useGamepadMenu } from './components/useGamepadMenu';
import { wildlifeHabitatDepth } from './world/wildlife';
import { AudioLevels, AudioSliders } from './components/AudioSliders';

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
  const [selectedOrigin, setSelectedOrigin] = useState<(typeof EXPLORE_ORIGINS)[number]>(CORAL_REEF_SITE);
  const [diveOrigin, setDiveOrigin] = useState<(typeof EXPLORE_ORIGINS)[number]>(CORAL_REEF_SITE);
  const [phase, setPhase] = useState<GamePhase>(autostart ? 'playing' : 'title');
  const [pendingMode, setPendingMode] = useState<GameMode>('voyage');
  const [cameraMode, setCameraMode] = useState<CameraMode>('first');
  const [muted, setMuted] = useState(false);
  const [audioLevels, setAudioLevels] = useState<AudioLevels>({ music: 0.75, effects: 0.8 });
  const [mapOpen, setMapOpen] = useState(false);
  const [speciesModalOpen, setSpeciesModalOpen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [tvMode, setTvMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [vrSupported, setVrSupported] = useState(false);
  const [vrActive, setVrActive] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const engineRef = useRef<WorldEngineHandle | null>(null);

  const initialSim = useMemo(
    () =>
      createInitialPlayerState(
        MARINE_SPECIES[1],
        CORAL_REEF_SITE.lat,
        CORAL_REEF_SITE.lon,
        CORAL_REEF_SITE.spawnDepthM,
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
    seafloorDepthM: CORAL_REEF_SITE.seafloorDepthM,
    oceanName: 'South Pacific Ocean',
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
    nearbyLandmark: CORAL_REEF_SITE.name,
    outcome: 'none',
    boostActive: false,
    mode: 'voyage',
    verticalSpeedMps: 0,
    lampEnabled: false,
  });

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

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

  const startGame = useCallback(
    (mode: GameMode, overrideSpecies?: MarineSpecies, site = selectedOrigin) => {
      const sp = overrideSpecies || selectedSpecies;
      const habitatDepth = mode === 'wildlife' ? wildlifeHabitatDepth(sp) : undefined;
      const goOffshore = (mode === 'escape' && (site.id === CORAL_REEF_SITE.id || site.id === HUMPBACK_SITE.id))
        || (habitatDepth !== undefined && habitatDepth >= site.seafloorDepthM);
      const origin = goOffshore ? EXPLORE_ORIGINS[0] : site;
      const whaleDive = origin.id === HUMPBACK_SITE.id && mode === 'voyage';
      const depth = habitatDepth ?? (mode === 'escape' || origin.id === CORAL_REEF_SITE.id || whaleDive
        ? origin.spawnDepthM
        : Math.min(45, Math.round(origin.seafloorDepthM * 0.25)));
      setDiveOrigin(origin);
      engineRef.current?.resetRun(sp, origin.lat, origin.lon, depth, mode);
      setPendingMode(mode);
      setPhase(whaleDive ? 'playing' : 'loading');
      setMapOpen(false);
      setSpeciesModalOpen(false);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [selectedSpecies, selectedOrigin],
  );

  const startWhaleDive = useCallback(() => {
    setCameraMode('first');
    startGame('voyage', SPECIES_BY_ID.diver, HUMPBACK_SITE);
  }, [startGame]);

  const handleToggleVR = useCallback(async () => {
    if (!engineRef.current) return;
    const active = await engineRef.current.toggleVR();
    if (active && phase === 'title') startGame('voyage');
    else if (!active && !vrActive) {
      showToast(vrSupported ? 'Unable to open a WebXR session' : 'Connect a WebXR headset and open Deepsee in its browser.');
    }
  }, [phase, startGame, vrActive, vrSupported, showToast]);

  const openPicker = useCallback((mode: GameMode) => {
    setPendingMode(mode);
    setSpeciesModalOpen(true);
  }, []);

  const handleLoadingComplete = useCallback(() => {
    setPhase('playing');
  }, []);

  const handleBack = useCallback(() => {
    if (mapOpen) setMapOpen(false);
    else if (speciesModalOpen) setSpeciesModalOpen(false);
    else if (phase === 'playing') setPhase('paused');
    else if (phase === 'paused' || phase === 'loading') setPhase('playing');
  }, [mapOpen, speciesModalOpen, phase]);

  useGamepadMenu({ inMenu: phase !== 'playing' || mapOpen || speciesModalOpen, explorerPicker: speciesModalOpen, onBack: handleBack });

  // Global keyboard shortcuts (Title Enter, Pause Esc/P, Map M, Explorer E, View V, Swim Stroke B, Sonar F, HUD H)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'title') {
        if (e.code === 'Enter' && !speciesModalOpen && !mapOpen && e.target === document.body) {
          e.preventDefault();
          startWhaleDive();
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
        handleBack();
        return;
      }

      if (mapOpen && e.code === 'KeyM') {
        setMapOpen(false);
        return;
      }
      if (phase === 'playing' && !mapOpen && !speciesModalOpen) {
        if (e.code === 'KeyM') {
          setMapOpen((v) => !v);
        } else if (e.code === 'KeyE' && !mapOpen) {
          setSpeciesModalOpen((v) => !v);
        } else if (e.code === 'KeyV') {
          toggleCameraMode();
        } else if (e.code === 'KeyF') {
          engineRef.current?.triggerSonarPing();
        } else if (e.code === 'KeyB') {
          engineRef.current?.triggerSwimStroke();
        } else if (e.code === 'KeyH') {
          setHudHidden((v) => !v);
        } else if (e.code === 'KeyL' && !e.repeat) {
          engineRef.current?.toggleLamp();
        } else if (e.code === 'KeyR' && !e.repeat) {
          engineRef.current?.interact();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, mapOpen, speciesModalOpen, startWhaleDive, toggleCameraMode, handleBack]);

  const handleSpeciesSwitch = useCallback(
    (sp: MarineSpecies) => {
      setSelectedSpecies(sp);
      engineRef.current?.switchSpecies(sp);
      showToast(`Exploring as ${sp.name}`);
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
    <div className="relative w-full h-full overflow-hidden bg-[#020812]" data-tv-mode={tvMode ? 'on' : undefined}>
      {/* Isolated Full-Bleed 3D WebGL + WebXR Viewport */}
      <OceanWorldCanvas
        phase={phase}
        cameraMode={cameraMode}
        initialSim={initialSim}
        muted={muted}
        musicVolume={audioLevels.music}
        effectsVolume={audioLevels.effects}
        pickerOpen={speciesModalOpen}
        controlsBlocked={speciesModalOpen || mapOpen}
        onTelemetry={setTelemetry}
        onBreachEvent={handleBreachEvent}
        onCrushedEvent={handleCrushedEvent}
        onLandmarkDiscovered={handleLandmarkDiscovered}
        onWildlifeEvent={showToast}
        onVRStatusChange={(supported, active) => {
          setVrSupported(supported);
          setVrActive(active);
        }}
        engineRef={engineRef}
      />

      {/* TITLE SCREEN OVERLAY (No bottom bar blocking ocean/fish) */}
      {phase === 'title' && (
        <div className="deepsee-title">
          <div className="deepsee-title-tools">
            <button type="button" className="explorer-icon" onClick={handleToggleVR} data-testid="vr-toggle-btn" aria-label="Toggle VR mode" title={vrActive ? 'Exit VR' : 'Enter VR'}>
              <Glasses size={19} />
            </button>
            <button type="button" className="explorer-icon" onClick={toggleFullscreen} data-testid="fullscreen-btn" aria-label="Toggle fullscreen">
              {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </div>
          <main className="deepsee-title-menu">
            <h1>Abyssal Run</h1>
            <div className="deepsee-title-actions">
              <button type="button" className="deepsee-primary" data-gamepad-default onClick={startWhaleDive}>Humpback dive</button>
              <button type="button" className="deepsee-secondary" onClick={() => openPicker('voyage')}>Choose explorer</button>
              <button type="button" className="deepsee-secondary" onClick={() => openPicker('wildlife')}>Live as a fish</button>
              <button type="button" className="deepsee-secondary" onClick={() => openPicker('escape')}>Deep-sea ascent</button>
            </div>
            <details className="deepsee-settings">
              <summary>Settings</summary>
              <div className="deepsee-settings-options">
                <label>
                  Dive site
                  <select value={selectedOrigin.id} onChange={(event) => handleOriginChange(event.currentTarget.value)}>
                    {EXPLORE_ORIGINS.map((origin) => <option key={origin.id} value={origin.id}>{origin.name}</option>)}
                  </select>
                </label>
                <label>
                  Camera
                  <select value={cameraMode} onChange={(event) => setCameraMode(event.currentTarget.value === 'first' ? 'first' : 'third')}>
                    <option value="third">Third person</option>
                    <option value="first">First person</option>
                  </select>
                </label>
                <AudioSliders levels={audioLevels} onChange={setAudioLevels} />
                <label className="deepsee-tv-option">
                  <input type="checkbox" checked={tvMode} onChange={(event) => setTvMode(event.currentTarget.checked)} />
                  TV mode
                </label>
                <details className="deepsee-controls-help">
                  <summary>Controls</summary>
                  <p>Keyboard · W / ↑ rise · S / ↓ dive · A / D or ← / → turn · Z / X forward / reverse</p>
                  <p>Shift burst · R spawn · L light</p>
                  <p>Gamepad · Left stick swim · Right stick look · RB rise · LB dive · RT burst · X spawn · Y light</p>
                  <p>VR · Left stick swim · Right stick turn · Right trigger rise · Left trigger dive · Grip burst</p>
                </details>
              </div>
            </details>
          </main>
        </div>
      )}

      {/* Short in-engine dive introduction */}
      <LoadingScreen
        open={phase === 'loading'}
        speciesName={selectedSpecies.name}
        originName={diveOrigin.name}
        onComplete={handleLoadingComplete}
      />

      {/* UNOBSTRUCTED PLAYING HUD OVERLAY (Top Perimeter Only — Zero Bottom Bar!) */}
      {phase === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none deepsee-playing">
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
                {telemetry.mode !== 'wildlife' && <div className="pointer-events-auto flex items-center gap-1 w-fit bg-[#04101f]/82 border border-cyan-400/20 p-0.5 rounded-lg mt-0.5">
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
                </div>}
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

      {phase === 'playing' && !hudHidden && !mapOpen && !speciesModalOpen && (
        <DiveControls telemetry={telemetry} engine={engineRef} />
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
        activeSpeciesId={phase === 'title' ? selectedSpecies.id : telemetry.speciesId}
        action={phase === 'title' ? 'Dive' : 'Switch explorer'}
        fishOnly={phase === 'title' ? pendingMode === 'wildlife' : telemetry.mode === 'wildlife'}
        onSelect={(species) => {
          if (phase === 'title') {
            setSelectedSpecies(species);
            startGame(pendingMode, species);
          } else {
            handleSpeciesSwitch(species);
          }
        }}
        onClose={() => setSpeciesModalOpen(false)}
      />

      {/* PAUSE & MILESTONE MODALS */}
      <GameModals
        phase={phase}
        telemetry={telemetry}
        audioLevels={audioLevels}
        tvMode={tvMode}
        onTvMode={setTvMode}
        onAudioChange={setAudioLevels}
        onResume={() => setPhase('playing')}
        onRestart={() => startGame(telemetry.mode, activeSpecies, diveOrigin)}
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
