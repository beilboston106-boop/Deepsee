import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createInitialPlayerState, stepPlayerSimulation } from './simulation';
import { SPECIES_BY_ID } from './species';
import { contactSeafloor, SwimCollision, SwimObstacles } from './swimCollision';

const move = (world: SwimCollision, start: Vector3, travel: Vector3, axis?: Vector3) =>
  world.move(start, travel, 0.4, new Vector3(), axis).add(start);

test('a fast swim hits the rock, and a glancing swim slides past its face', () => {
  const rocks = new SwimObstacles();
  rocks.add(new Vector3(), new Vector3(1, 1, 1));
  const world = new SwimCollision((point, radius, correction) => rocks.contact(point, radius, correction));
  const direct = move(world, new Vector3(-6, 0, 0), new Vector3(16, 0, 0));
  assert.ok(direct.x < -1.4 && direct.x > -1.45, `${direct.x} should stay at the near surface`);
  const hull = move(world, new Vector3(-6, 0, 0), new Vector3(16, 0, 0), new Vector3(0.8, 0, 0));
  assert.ok(hull.x < -2.2 && hull.x > -2.25, `${hull.x} should stop with the nose outside the rock`);
  const slide = move(world, new Vector3(-3, 0, 0), new Vector3(5, 0, 2));
  assert.ok(slide.z > 1.75 && slide.length() >= 1.4, 'tangential travel should continue along the surface');
  const retreated = move(world, direct, new Vector3(-1, 0, 0));
  assert.ok(retreated.x < direct.x - 0.99, 'backing away from an obstacle should work immediately');
  const camera = new Vector3(4, 0, 0);
  world.clipCamera(new Vector3(-4, 0, 0), camera);
  assert.ok(camera.x <= -1.2, 'the camera should stay on the visible side of the rock');
});

test('seabed contact blocks descent and allows a subsequent rise', () => {
  const world = new SwimCollision((point, radius, correction) => contactSeafloor(() => -12, point, radius, correction));
  const start = new Vector3(0, -9, 0);
  const onFloor = move(world, start, new Vector3(0, -15, 0));
  assert.ok(onFloor.y > -11.6 && onFloor.y < -11.55);
  assert.ok(move(world, onFloor, new Vector3(0, 2, 0)).y > -9.61);
});

test('blocked movement does not advance depth or geographic distance', () => {
  const state = createInitialPlayerState(SPECIES_BY_ID.sailfish, -18.29, 147.7, 12, 'wildlife');
  state.timeScale = 2500;
  for (let i = 0; i < 60; i++) {
    stepPlayerSimulation(state, { forward: 1, ascend: -1, strafe: 0, boost: true, yawDelta: 0, pitchDelta: 0 },
      1 / 60, 0, () => ({ x: 0, y: 0, z: 0 }));
  }
  assert.equal(state.depthM, 12);
  assert.equal(state.verticalVelMps, 0);
  assert.equal(state.distanceSwumKm, 0);
});
