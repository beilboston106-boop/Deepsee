import assert from 'node:assert/strict';
import test from 'node:test';
import { readGamepadSwim, readKeyboardSwim, readXrSwim } from './controllerInput';

function buttons(...down: number[]) {
  return Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }));
}

test('W/S and the arrows control depth independently of forward swimming', () => {
  for (const [key, direction] of [['KeyW', 1], ['ArrowUp', 1], ['KeyS', -1], ['ArrowDown', -1]] as const) {
    const input = readKeyboardSwim(new Set([key]));
    assert.equal(input.ascend, direction, key);
    assert.equal(input.forward, 0, key);
  }
  const input = readKeyboardSwim(new Set(['KeyZ', 'KeyD', 'ShiftRight', 'KeyW', 'ArrowDown']));
  assert.deepEqual(input, { forward: 1, turn: 1, ascend: 0, burst: true });
});

test('standard controls separate forward swim, camera, and vertical direction', () => {
  const rise = readGamepadSwim({ axes: [0.10, -0.90, 0.60, 0.12], buttons: buttons(5, 7) });
  assert.equal(rise.turn, 0);
  assert.ok(rise.forward > 0.8);
  assert.ok(rise.lookX > 0);
  assert.equal(rise.lookY, 0);
  assert.equal(rise.ascend, 1);
  assert.equal(rise.burst, true);

  const dive = readGamepadSwim({ axes: [0, 0, 0, 0], buttons: buttons(2, 4) });
  assert.equal(dive.ascend, -1);
  assert.equal(dive.interact, true);
});

test('paired XR controllers map separate triggers to rise and dive', () => {
  const left = { handedness: 'left', gamepad: { axes: [0, 0, 0, -0.75], buttons: buttons(0) } };
  const right = { handedness: 'right', gamepad: { axes: [0, 0, 0.75, 0], buttons: buttons(1, 4) } };
  const dive = readXrSwim([left, right]);
  assert.ok(dive.forward > 0.6 && dive.turn > 0.6);
  assert.equal(dive.ascend, -1);
  assert.equal(dive.burst, true);
  assert.equal(dive.interact, true);
  const rise = readXrSwim([{ ...right, gamepad: { ...right.gamepad, buttons: buttons(0) } }]);
  assert.equal(rise.ascend, 1);
});
