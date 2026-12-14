import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLand,
  haversineDistanceKm,
  initialBearingDeg,
  getOceanInfo,
  stepLatLon,
  formatEta,
} from './earthOcean';
import { SPECIES_BY_ID, kmhToMps } from './species';
import { createInitialPlayerState, stepPlayerSimulation } from './simulation';

test('real-world land vs ocean detection distinguishes continents and ocean basins', () => {
  // Challenger Deep (Pacific) -> Ocean
  assert.equal(isLand(11.37, 142.59), false);
  // Central North America (Kansas) -> Land
  assert.equal(isLand(39.0, -98.0), true);
  // Sahara (Africa) -> Land
  assert.equal(isLand(23.0, 12.0), true);
  // Mid-Atlantic Ridge -> Ocean
  assert.equal(isLand(30.12, -42.12), false);
  // Strait of Gibraltar -> Navigable water
  assert.equal(isLand(35.98, -5.5), false);
});

test('haversine distance and bearing match real-world Earth geometry', () => {
  // Equator 1 degree of longitude is ~111.19 km
  const dist = haversineDistanceKm(0, 0, 0, 1);
  assert.ok(dist > 110 && dist < 112.5, `Expected ~111.2 km, got ${dist}`);

  // Due East bearing is ~90 deg
  const brng = initialBearingDeg(0, 0, 0, 10);
  assert.ok(Math.abs(brng - 90) < 0.5, `Expected 90 deg, got ${brng}`);
});

test('ocean bathymetry and currents respond to real geographic regions', () => {
  const mariana = getOceanInfo(11.37, 142.59, 4000);
  assert.equal(mariana.oceanName, 'North Pacific Ocean');
  assert.ok(mariana.seafloorDepthM > 10000);
  assert.equal(mariana.zoneLabel, 'Midnight Zone');

  const gulfStream = getOceanInfo(35.0, -70.0, 10);
  assert.equal(gulfStream.oceanName, 'North Atlantic Ocean');
  assert.equal(gulfStream.currentName, 'Gulf Stream');
  assert.ok(gulfStream.currentEastMps > 1.0);
});

test('species biological speed governs travel rate and ETA accurately', () => {
  const sailfish = SPECIES_BY_ID['sailfish'];
  const greenland = SPECIES_BY_ID['greenland_shark'];
  assert.ok(sailfish.burstSpeedKmh > 100);
  assert.ok(greenland.burstSpeedKmh < 5);

  const etaSail = formatEta(110, sailfish.burstSpeedKmh);
  assert.equal(etaSail, '1.0 hrs');

  const simFast = createInitialPlayerState(sailfish, 11.37, 142.59, 50, 'voyage');
  const simSlow = createInitialPlayerState(greenland, 11.37, 142.59, 50, 'voyage');

  for (let i = 0; i < 40; i++) {
    stepPlayerSimulation(
      simFast,
      { forward: 1, strafe: 0, ascend: 0, boost: true, yawDelta: 0, pitchDelta: 0 },
      0.05,
    );
    stepPlayerSimulation(
      simSlow,
      { forward: 1, strafe: 0, ascend: 0, boost: true, yawDelta: 0, pitchDelta: 0 },
      0.05,
    );
  }

  assert.ok(
    simFast.speedMps > kmhToMps(85),
    `Sailfish should accelerate toward 110 km/h, got ${simFast.speedMps * 3.6} km/h`,
  );
  assert.ok(
    simFast.distanceSwumKm > simSlow.distanceSwumKm * 10,
    'Sailfish should cover vastly more real-world ocean distance than Greenland shark',
  );
});

test('land collision prevents swimming through continental interiors', () => {
  // Just offshore of Portugal, swimming straight East into Iberia
  const res = stepLatLon(39.0, -9.8, 0, 50000, 1.0);
  assert.equal(isLand(res.lat, res.lon), false);
});

test('escaping from shallow depth triggers surface breach milestone', () => {
  const mako = SPECIES_BY_ID['mako'];
  const sim = createInitialPlayerState(mako, 11.37, 142.59, 4.0, 'escape');
  let breached = false;
  for (let i = 0; i < 60; i++) {
    const out = stepPlayerSimulation(
      sim,
      { forward: 1, strafe: 0, ascend: 1, boost: true, yawDelta: 0, pitchDelta: 0 },
      0.05,
    );
    if (out.justBreached) breached = true;
  }
  assert.equal(breached, true);
  assert.equal(sim.hasBreached, true);
  assert.equal(sim.outcome, 'escaped');
});

test('exploration mode supports abyssal diving without crush failure and swimmer stroke surge', () => {
  const diver = SPECIES_BY_ID['diver'];
  const sailfish = SPECIES_BY_ID['sailfish'];
  assert.ok(diver, 'Oceanic Free-Diver should exist in species catalog');

  const sim = createInitialPlayerState(sailfish, 11.37, 142.59, 6000, 'voyage');
  for (let i = 0; i < 200; i++) {
    const out = stepPlayerSimulation(
      sim,
      { forward: 1, strafe: 0, ascend: 0, boost: true, yawDelta: 0, pitchDelta: 0, swimStrokeBoost: 0.8 },
      0.05,
    );
    assert.equal(out.justCrushed, false);
  }
  assert.equal(sim.outcome, 'none');
  assert.equal(sim.pressureIntegrity, 100);
});

test('direct ascent overrides reverse thrust and still permits a downward dive', () => {
  const sim = createInitialPlayerState(SPECIES_BY_ID.sailfish, -18.29, 147.7, 12, 'wildlife');
  const input = { forward: -1, strafe: 0, ascend: 1, boost: false, yawDelta: 0, pitchDelta: 0 };
  for (let i = 0; i < 30; i++) stepPlayerSimulation(sim, input, 1 / 60);
  const raised = sim.depthM;
  assert.ok(raised < 11, `ascent should lower meters below surface, got ${raised}`);
  for (let i = 0; i < 60; i++) stepPlayerSimulation(sim, { ...input, forward: 0, ascend: -1 }, 1 / 60);
  assert.ok(sim.depthM > raised + 2);
  assert.equal(sim.outcome, 'none');
});
