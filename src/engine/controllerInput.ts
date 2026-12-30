export interface PadSnapshot {
  axes: ArrayLike<number>;
  buttons: ArrayLike<{ pressed: boolean; value: number }>;
}

const DEADZONE = 0.19;
const FORWARD = ['KeyZ'];
const REVERSE = ['KeyX'];
const TURN_RIGHT = ['KeyD', 'ArrowRight'];
const TURN_LEFT = ['KeyA', 'ArrowLeft'];
const RISE = ['KeyW', 'ArrowUp', 'Space', 'PageUp'];
const DIVE = ['KeyS', 'ArrowDown', 'KeyC', 'ControlLeft', 'KeyQ', 'PageDown'];
const BURST = ['ShiftLeft', 'ShiftRight'];
const SWIM_KEYS = new Set([...FORWARD, ...REVERSE, ...TURN_RIGHT, ...TURN_LEFT, ...RISE, ...DIVE, ...BURST]);

export function isKeyboardSwimKey(code: string) {
  return SWIM_KEYS.has(code);
}

export function readKeyboardSwim(keys: ReadonlySet<string>) {
  const axis = (positive: string[], negative: string[]) =>
    Number(positive.some((key) => keys.has(key))) - Number(negative.some((key) => keys.has(key)));
  return {
    forward: axis(FORWARD, REVERSE),
    turn: axis(TURN_RIGHT, TURN_LEFT),
    ascend: axis(RISE, DIVE),
    burst: BURST.some((key) => keys.has(key)),
  };
}

export function stick(value = 0): number {
  const magnitude = Math.min(1, Math.abs(value));
  return magnitude <= DEADZONE ? 0 : Math.sign(value) * (magnitude - DEADZONE) / (1 - DEADZONE);
}

export function pressed(pad: PadSnapshot, index: number): boolean {
  const button = pad.buttons[index];
  return Boolean(button && (button.pressed || button.value > 0.55));
}

export function standardGamepad(): Gamepad | undefined {
  return Array.from(navigator.getGamepads?.() ?? []).find((pad): pad is Gamepad => Boolean(pad?.connected && pad.mapping === 'standard'));
}

export function readGamepadSwim(pad: PadSnapshot) {
  return {
    forward: stick(-(pad.axes[1] ?? 0)),
    turn: stick(pad.axes[0]),
    lookX: stick(pad.axes[2]),
    lookY: stick(-(pad.axes[3] ?? 0)),
    ascend: Number(pressed(pad, 5)) - Number(pressed(pad, 4)),
    burst: pressed(pad, 7),
    stroke: pressed(pad, 0),
    interact: pressed(pad, 2),
    lamp: pressed(pad, 3),
  };
}

export function readXrSwim(sources: Iterable<{ handedness: string; gamepad?: PadSnapshot | null }>) {
  const input = { forward: 0, turn: 0, ascend: 0, burst: false, interact: false, lamp: false };
  for (const source of sources) {
    const pad = source.gamepad;
    if (!pad) continue;
    const x = stick(pad.axes[2] ?? pad.axes[0]);
    const y = stick(pad.axes[3] ?? pad.axes[1]);
    if (source.handedness === 'right') {
      input.turn = x;
      input.ascend += Number(pressed(pad, 0));
      input.interact = pressed(pad, 4);
    } else {
      input.forward = -y;
      input.ascend += source.handedness === 'left' ? -Number(pressed(pad, 0)) : Number(pressed(pad, 0));
      input.lamp = pressed(pad, 4);
      if (source.handedness === 'none') input.turn = x;
    }
    input.burst ||= pressed(pad, 1);
  }
  return input;
}
