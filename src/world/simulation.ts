import { kmhToMps, MarineSpecies } from './species';
import { getOceanInfo, haversineDistanceKm, initialBearingDeg, stepLatLon } from './earthOcean';

export type GameMode = 'escape' | 'voyage' | 'wildlife';
export type GamePhase = 'title' | 'loading' | 'playing' | 'paused' | 'gameover';
export type CameraMode = 'third' | 'first';
export const MAX_SWIM_STEP_SECONDS = 0.05;

export interface SimInput {
  forward: number; // -1..1
  strafe: number;  // -1..1
  ascend: number;  // -1..1 (positive rises)
  boost: boolean;
  yawDelta: number;
  pitchDelta: number;
  swimStrokeBoost?: number; // 0..1 rhythmic paddle / VR stroke surge
}

interface LocalDisplacement {
  x: number;
  y: number;
  z: number;
}

export interface PlayerSimState {
  mode: GameMode;
  species: MarineSpecies;
  lat: number;
  lon: number;
  depthM: number; // 0 = water surface, positive = meters underwater, negative = breaching air!
  headingRad: number; // 0 = North (+Z/-Z mapped), clockwise bearing
  pitchRad: number; // positive = swimming upward toward surface
  rollRad: number;
  speedMps: number;
  verticalVelMps: number;
  stamina: number; // 0..100
  pressureIntegrity: number; // 0..100
  boostActive: boolean;
  hasBreached: boolean;
  elapsedRunSec: number;
  distanceSwumKm: number;
  maxDepthEscapedM: number;
  topSpeedKmh: number;
  timeScale: number; // 1x true speed, or voyage warp multiplier (1, 100, 2500, 15000)
  waypointId: string | null;
  waypointLat: number | null;
  waypointLon: number | null;
  waypointName: string | null;
  hitLandWarning: boolean;
  discoveredLandmarks: string[];
  outcome: 'none' | 'escaped' | 'crushed';
}

export function createInitialPlayerState(
  species: MarineSpecies,
  spawnLat: number,
  spawnLon: number,
  spawnDepthM: number,
  mode: GameMode = 'voyage',
): PlayerSimState {
  return {
    mode,
    species,
    lat: spawnLat,
    lon: spawnLon,
    depthM: spawnDepthM,
    headingRad: 0,
    pitchRad: mode === 'escape' ? 0.25 : 0,
    rollRad: 0,
    speedMps: 0,
    verticalVelMps: 0,
    stamina: 100,
    pressureIntegrity: 100,
    boostActive: false,
    hasBreached: mode !== 'escape' || spawnDepthM <= 2,
    elapsedRunSec: 0,
    distanceSwumKm: 0,
    maxDepthEscapedM: spawnDepthM,
    topSpeedKmh: 0,
    timeScale: 1,
    waypointId: null,
    waypointLat: null,
    waypointLon: null,
    waypointName: null,
    hitLandWarning: false,
    discoveredLandmarks: [],
    outcome: 'none',
  };
}

/**
 * Pure simulation step for player movement, real-world animal speed, ocean current drift,
 * rhythmic swim propulsion, and spherical lat/lon advancement.
 */
export function stepPlayerSimulation(
  state: PlayerSimState,
  input: SimInput,
  rawDt: number,
  updraftBoost = 0,
  resolveMovement?: (x: number, y: number, z: number, floorDepth: number) => LocalDisplacement,
): {
  localDeltaX: number;
  localDeltaY: number;
  localDeltaZ: number;
  justBreached: boolean;
  justCrushed: boolean;
} {
  const dt = Math.min(Math.max(rawDt, 0), MAX_SWIM_STEP_SECONDS);
  state.elapsedRunSec += dt;

  const sp = state.species;
  const cruiseMps = kmhToMps(sp.cruiseSpeedKmh);
  const burstMps = kmhToMps(sp.burstSpeedKmh);
  const strokeSurge = Math.max(0, Math.min(1, input.swimStrokeBoost ?? 0));

  // Heading & pitch steering scaled by species agility
  const turnInput = input.strafe;
  state.headingRad = (state.headingRad + turnInput * sp.turnRate * dt + input.yawDelta) % (Math.PI * 2);
  if (state.headingRad < 0) state.headingRad += Math.PI * 2;

  const targetRoll = -turnInput * 0.42;
  state.rollRad += (targetRoll - state.rollRad) * (1 - Math.exp(-8 * dt));

  const pitchInput = input.ascend;
  const desiredPitch =
    pitchInput !== 0
      ? pitchInput * 0.95
      : state.pitchRad * Math.exp(-1.5 * dt);
  state.pitchRad += (desiredPitch - state.pitchRad) * (1 - Math.exp(-sp.pitchRate * 3.0 * dt));
  state.pitchRad = Math.max(-1.15, Math.min(1.15, state.pitchRad + input.pitchDelta));

  // Stamina & Burst speed logic (gentle stamina recovery so exploration stays fluid)
  const wantsBoost = input.boost && state.stamina > 2 && (Math.abs(input.forward) > 0.05 || Math.abs(input.ascend) > 0.05 || strokeSurge > 0.1);
  state.boostActive = wantsBoost || strokeSurge > 0.35;
  if (wantsBoost) {
    state.stamina = Math.max(0, state.stamina - sp.staminaDrainPerSec * 0.55 * dt);
  } else {
    state.stamina = Math.min(100, state.stamina + 14.0 * dt);
  }

  // Forward propulsion at authentic species biological speed + natural swim stroke cadence
  let targetSpeed = 0;
  if (strokeSurge > 0.05) {
    targetSpeed = Math.max(cruiseMps * 0.9, burstMps * (0.65 + strokeSurge * 0.35));
  } else if (input.forward > 0.01) {
    targetSpeed = wantsBoost ? burstMps : cruiseMps * input.forward;
  } else if (Math.abs(input.ascend) > 0.05) {
    targetSpeed = wantsBoost ? burstMps * 0.78 : cruiseMps * 0.82;
  } else if (input.forward < -0.01) {
    targetSpeed = cruiseMps * 0.35 * input.forward;
  } else {
    // Serene forward idle glide
    targetSpeed = cruiseMps * 0.18;
  }

  const accelRate = wantsBoost || strokeSurge > 0.1 ? 6.8 : 4.2;
  state.speedMps += (targetSpeed - state.speedMps) * (1 - Math.exp(-accelRate * dt));

  // Ocean info at current lat/lon/depth
  const ocean = getOceanInfo(state.lat, state.lon, state.depthM);

  // Decompose velocity into 3D heading + pitch (true biological speed magnitude)
  const cosPitch = Math.cos(state.pitchRad);
  const sinPitch = Math.sin(state.pitchRad);
  const horizSpeed = state.speedMps * cosPitch;

  const velNorthMps = Math.cos(state.headingRad) * horizSpeed + ocean.currentNorthMps * 0.35;
  const velEastMps = Math.sin(state.headingRad) * horizSpeed + ocean.currentEastMps * 0.35;

  // Vertical speed (positive y = ascending toward surface)
  const swimClimb = state.speedMps * sinPitch;
  const verticalAuthority = (wantsBoost ? burstMps : cruiseMps) * 0.68 * input.ascend;
  const climbComponent = (
    input.ascend > 0.05 ? Math.max(swimClimb, verticalAuthority)
      : input.ascend < -0.05 ? Math.min(swimClimb, verticalAuthority)
      : swimClimb
  ) + updraftBoost;
  state.verticalVelMps += (climbComponent - state.verticalVelMps) * (1 - Math.exp(-8 * dt));

  // Surface breaching physics: if above water (depthM < 0), gravity pulls back into sea!
  let nextDepth = state.depthM - state.verticalVelMps * dt * Math.min(state.timeScale, 8);
  if (nextDepth < 0) {
    state.verticalVelMps -= 14.5 * dt;
    if (nextDepth < -6.5) nextDepth = -6.5;
  }
  // Clamp against local seafloor
  const maxFloor = Math.max(25, ocean.seafloorDepthM);
  if (!resolveMovement && nextDepth > maxFloor) {
    nextDepth = maxFloor;
    if (state.verticalVelMps < 0) state.verticalVelMps = 0;
  }

  const visualScale = state.timeScale > 1 ? 1 + Math.log10(state.timeScale) * 1.4 : 1;
  const geoScale = state.timeScale / visualScale;
  const project = (x: number, z: number) => stepLatLon(state.lat, state.lon, -z * geoScale, x * geoScale, 1);
  let x = velEastMps * dt * visualScale;
  let y = state.depthM - nextDepth;
  let z = -velNorthMps * dt * visualScale;
  let geoStep = project(x, z);
  let hitLand = geoStep.hitLand;
  if (hitLand) {
    if (geoStep.lon === state.lon) x = 0;
    if (geoStep.lat === state.lat) z = 0;
  }
  if (resolveMovement) {
    const resolved = resolveMovement(x, y, z, maxFloor);
    const distanceSq = x * x + z * z;
    if (distanceSq > 1e-6) {
      const carried = Math.max(0, Math.min(1, (resolved.x * x + resolved.z * z) / distanceSq));
      if (carried < 1) state.speedMps *= 0.35 + 0.65 * carried;
    }
    if (y !== 0 && (y - resolved.y) * Math.sign(y) > 1e-4) {
      const carried = resolved.y / y;
      state.verticalVelMps = carried > 0 ? state.verticalVelMps * carried : 0;
    }
    ({ x, y, z } = resolved);
    geoStep = project(x, z);
    hitLand ||= geoStep.hitLand;
    if (geoStep.hitLand) {
      if (geoStep.lon === state.lon) x = 0;
      if (geoStep.lat === state.lat) z = 0;
    }
  }
  state.depthM -= y;

  let justBreached = false;
  if (!state.hasBreached && state.depthM <= 0.25) {
    state.hasBreached = true;
    justBreached = true;
    if (state.mode === 'escape') {
      state.outcome = 'escaped';
    }
  }

  // Pure Exploration mode: zero crush damage, full serenity at any depth
  state.pressureIntegrity = 100;
  const justCrushed = false;

  // Advance real-world Earth coordinates at true biological speed * timeScale
  const stepDistKm = haversineDistanceKm(state.lat, state.lon, geoStep.lat, geoStep.lon);
  state.lat = geoStep.lat;
  state.lon = geoStep.lon;
  state.hitLandWarning = hitLand;
  state.distanceSwumKm += stepDistKm;

  const currentKmh = dt > 0 ? Math.hypot(x / (dt * visualScale), z / (dt * visualScale), state.verticalVelMps) * 3.6 : 0;
  if (currentKmh > state.topSpeedKmh) {
    state.topSpeedKmh = currentKmh;
  }

  // Local 3D world displacement (where +Z is South, -Z is North, +X is East, +Y is Up)
  return {
    localDeltaX: x,
    localDeltaY: y,
    localDeltaZ: z,
    justBreached,
    justCrushed,
  };
}

export function getWaypointNav(state: PlayerSimState): {
  distanceKm: number;
  bearingDeg: number;
  relativeAngleRad: number;
} | null {
  if (state.waypointLat === null || state.waypointLon === null) return null;
  const distanceKm = haversineDistanceKm(state.lat, state.lon, state.waypointLat, state.waypointLon);
  const bearingDeg = initialBearingDeg(state.lat, state.lon, state.waypointLat, state.waypointLon);
  const bearingRad = (bearingDeg * Math.PI) / 180;
  let rel = bearingRad - state.headingRad;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  return { distanceKm, bearingDeg, relativeAngleRad: rel };
}
