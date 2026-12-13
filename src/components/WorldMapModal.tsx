import { useEffect, useRef, useState } from 'react';
import { Compass, MapPin, Navigation, X } from 'lucide-react';
import {
  formatEta,
  formatLatLon,
  getLandPolygons,
  getOceanInfo,
  haversineDistanceKm,
  isLand,
  OCEAN_LANDMARKS,
  OceanLandmark,
} from '../world/earthOcean';
import { MarineSpecies } from '../world/species';

interface WorldMapModalProps {
  open: boolean;
  playerLat: number;
  playerLon: number;
  headingDeg: number;
  activeSpecies: MarineSpecies;
  waypointName: string | null;
  onClose: () => void;
  onSetWaypoint: (id: string | null, lat: number, lon: number, name: string) => void;
  onTeleport: (lat: number, lon: number, depthM: number) => void;
}

export function WorldMapModal({
  open,
  playerLat,
  playerLon,
  headingDeg,
  activeSpecies,
  waypointName,
  onClose,
  onSetWaypoint,
  onTeleport,
}: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<{
    id: string | null;
    name: string;
    region: string;
    lat: number;
    lon: number;
    depthM: number;
    description: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    const lonToX = (lon: number) => ((lon + 180) / 360) * w;
    const latToY = (lat: number) => ((90 - lat) / 180) * h;

    // Deep ocean bathymetric backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#09223b');
    bgGrad.addColorStop(0.5, '#041428');
    bgGrad.addColorStop(1, '#071c33');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ocean trench shading
    const trenches: Array<[number, number, number]> = [
      [142.59, 11.37, 42],
      [-67.32, 19.72, 34],
      [-174.73, -23.26, 38],
      [109.97, -10.32, 36],
    ];
    for (const [tlon, tlat, r] of trenches) {
      const tx = lonToX(tlon);
      const ty = latToY(tlat);
      const rg = ctx.createRadialGradient(tx, ty, 2, tx, ty, r);
      rg.addColorStop(0, 'rgba(2, 6, 16, 0.92)');
      rg.addColorStop(1, 'rgba(2, 6, 16, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lat/Lon graticule
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      const x = lonToX(lon);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = latToY(lat);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Equator
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, latToY(0));
    ctx.lineTo(w, latToY(0));
    ctx.stroke();

    // Landmasses
    const polys = getLandPolygons();
    for (const poly of polys) {
      ctx.beginPath();
      poly.ring.forEach(([lon, lat], idx) => {
        const x = lonToX(lon);
        const y = latToY(lat);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = '#142636';
      ctx.fill();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Ocean landmarks
    for (const lm of OCEAN_LANDMARKS) {
      const lx = lonToX(lm.lon);
      const ly = latToY(lm.lat);
      ctx.beginPath();
      ctx.arc(lx, ly, lm.isEscapeOrigin ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = lm.isEscapeOrigin ? '#fb923c' : '#22d3ee';
      ctx.fill();
      ctx.strokeStyle = '#020812';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Route line if a point is selected
    const px = lonToX(playerLon);
    const py = latToY(playerLat);
    if (selectedPoint) {
      const sx = lonToX(selectedPoint.lon);
      const sy = latToY(selectedPoint.lat);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Player live marker + heading arrow
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((headingDeg * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.strokeStyle = '#020812';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }, [open, playerLat, playerLon, headingDeg, selectedPoint]);

  if (!open) return null;

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    const lon = xRatio * 360 - 180;
    const lat = 90 - yRatio * 180;

    // Snap to nearby landmark if within 4 deg
    let nearest: OceanLandmark | null = null;
    let bestD = 999;
    for (const lm of OCEAN_LANDMARKS) {
      const d = Math.hypot(lm.lat - lat, lm.lon - lon);
      if (d < 4.5 && d < bestD) {
        bestD = d;
        nearest = lm;
      }
    }

    if (nearest) {
      setSelectedPoint({
        id: nearest.id,
        name: nearest.name,
        region: nearest.region,
        lat: nearest.lat,
        lon: nearest.lon,
        depthM: nearest.spawnDepthM,
        description: nearest.description,
      });
      return;
    }

    if (isLand(lat, lon)) {
      return;
    }

    const info = getOceanInfo(lat, lon, 50);
    setSelectedPoint({
      id: null,
      name: `${info.oceanName} Waypoint`,
      region: `${info.currentName} · Seafloor ${info.seafloorDepthM.toLocaleString()} m`,
      lat,
      lon,
      depthM: Math.min(80, Math.round(info.seafloorDepthM * 0.4)),
      description: `Open ocean coordinates at ${formatLatLon(lat, lon)}.`,
    });
  };

  const targetDistKm = selectedPoint
    ? haversineDistanceKm(playerLat, playerLon, selectedPoint.lat, selectedPoint.lon)
    : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#020812]/88"
      role="dialog"
      aria-label="Global Ocean Navigation Chart"
    >
      <div className="w-full max-w-5xl rounded-xl border border-cyan-400/25 bg-[#05101f] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-cyan-400/15">
          <div className="flex items-center gap-3">
            <Compass className="w-5 h-5 text-cyan-300" />
            <div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                Global Ocean Navigation Chart
              </h2>
              <p className="text-xs text-slate-400 font-mono-tabular">
                Current Position: {formatLatLon(playerLat, playerLon)}
                {waypointName ? ` · Active Course: ${waypointName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ocean Chart"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 flex-1 overflow-y-auto">
          <div className="lg:col-span-8 p-4 flex flex-col gap-3">
            <div className="relative rounded-lg overflow-hidden border border-cyan-400/20 bg-[#041428]">
              <canvas
                ref={canvasRef}
                width={900}
                height={450}
                onClick={handleCanvasClick}
                data-testid="world-map-canvas"
                className="w-full h-auto cursor-crosshair block"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
              <span>Click any ocean point or marker to plot course or dive directly.</span>
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-yellow-300 inline-block" /> You
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-400 inline-block" /> Deep Trench
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" /> Ocean Landmark
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-cyan-400/15 p-4 flex flex-col gap-3 bg-[#040d1a]">
            {selectedPoint && targetDistKm !== null ? (
              <div className="rounded-lg border border-cyan-400/25 bg-[#07172b] p-3.5 flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-white text-base">
                      {selectedPoint.name}
                    </h3>
                    <p className="text-xs text-cyan-300">{selectedPoint.region}</p>
                  </div>
                  <MapPin className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedPoint.description}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1 text-xs font-mono-tabular">
                  <div className="bg-[#030b16] rounded px-2.5 py-2">
                    <div className="text-slate-400 text-[11px]">Distance</div>
                    <div className="text-white font-semibold">
                      {Math.round(targetDistKm).toLocaleString()} km
                    </div>
                  </div>
                  <div className="bg-[#030b16] rounded px-2.5 py-2">
                    <div className="text-slate-400 text-[11px]">
                      ETA ({activeSpecies.burstSpeedKmh} km/h)
                    </div>
                    <div className="text-cyan-300 font-semibold">
                      {formatEta(targetDistKm, activeSpecies.burstSpeedKmh)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSetWaypoint(
                        selectedPoint.id,
                        selectedPoint.lat,
                        selectedPoint.lon,
                        selectedPoint.name,
                      );
                      onClose();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Set Course
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onTeleport(selectedPoint.lat, selectedPoint.lon, selectedPoint.depthM);
                      onClose();
                    }}
                    className="px-3 py-2 rounded-lg border border-cyan-400/35 hover:bg-cyan-400/10 text-cyan-200 font-semibold text-xs transition-colors whitespace-nowrap"
                  >
                    Travel Now
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-700/60 bg-[#07172b]/60 p-3.5 text-xs text-slate-300">
                Select any destination on the chart or choose a real-world ocean landmark below to calculate distance and biological travel ETA.
              </div>
            )}

            <div className="text-xs font-semibold text-slate-400 pt-1">
              Famous Ocean Landmarks & Trenches
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[260px] pr-1">
              {OCEAN_LANDMARKS.map((lm) => {
                const dist = haversineDistanceKm(playerLat, playerLon, lm.lat, lm.lon);
                const isSelected = selectedPoint?.id === lm.id;
                return (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() =>
                      setSelectedPoint({
                        id: lm.id,
                        name: lm.name,
                        region: lm.region,
                        lat: lm.lat,
                        lon: lm.lon,
                        depthM: lm.spawnDepthM,
                        description: lm.description,
                      })
                    }
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-800 bg-[#07172b]/50 hover:border-cyan-400/40 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{lm.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">{lm.region}</div>
                    </div>
                    <div className="text-right shrink-0 font-mono-tabular">
                      <div className="text-[11px] text-cyan-300">
                        {Math.round(dist).toLocaleString()} km
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatEta(dist, activeSpecies.burstSpeedKmh)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
