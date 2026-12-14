import { useEffect, useRef } from 'react';
import { pressed, standardGamepad, stick } from '../engine/controllerInput';

interface GamepadMenuProps {
  inMenu: boolean;
  explorerPicker: boolean;
  onBack: () => void;
}

const CONTROLS = 'button:not([disabled]), summary, select, input[type="range"], input[type="checkbox"], a[href]';

export function useGamepadMenu({ inMenu, explorerPicker, onBack }: GamepadMenuProps) {
  const sampled = useRef({ index: -1, accept: false, back: false, up: false, down: false, left: false, right: false });
  useEffect(() => {
    let frame = 0;

    function controls() {
      const activeMenu = document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], .dive-intro, .deepsee-title');
      const root = activeMenu ?? document.querySelector('[role="dialog"]') ?? document.body;
      return Array.from(root.querySelectorAll<HTMLElement>(CONTROLS)).filter((element) => element.getClientRects().length > 0);
    }

    function move(direction: number) {
      const list = controls();
      if (!list.length) return;
      const focused = list.indexOf(document.activeElement as HTMLElement);
      const next = focused < 0 ? (direction > 0 ? 0 : list.length - 1) : (focused + direction + list.length) % list.length;
      list[next].focus({ preventScroll: true });
    }

    function poll() {
      frame = window.requestAnimationFrame(poll);
      const pad = standardGamepad();
      if (!pad) { sampled.current.index = -1; return; }
      const state = {
        index: pad.index,
        accept: pressed(pad, 0),
        back: pressed(pad, 1) || pressed(pad, 9),
        up: pressed(pad, 12) || stick(pad.axes[1]) < -0.55,
        down: pressed(pad, 13) || stick(pad.axes[1]) > 0.55,
        left: pressed(pad, 14) || stick(pad.axes[0]) < -0.55,
        right: pressed(pad, 15) || stick(pad.axes[0]) > 0.55,
      };
      const previous = sampled.current.index === pad.index ? sampled.current :
        { accept: false, back: false, up: false, down: false, left: false, right: false };
      sampled.current = state;
      if (state.back && !previous.back) onBack();
      if (inMenu) {
        if (state.up && !previous.up) move(-1);
        if (state.down && !previous.down) move(1);
        const left = state.left && !previous.left;
        const right = state.right && !previous.right;
        if (left || right) {
          if (explorerPicker) {
            document.querySelector<HTMLButtonElement>(left ? '.explorer-arrow-left' : '.explorer-arrow-right')?.click();
          } else {
            const element = document.activeElement;
            if (element instanceof HTMLInputElement && element.type === 'range') {
              const min = Number(element.min || 0);
              const max = Number(element.max || 100);
              const value = Math.max(min, Math.min(max, element.valueAsNumber + (left ? -5 : 5)));
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, String(value));
              element.dispatchEvent(new Event('input', { bubbles: true }));
            } else if (element instanceof HTMLSelectElement) {
              element.selectedIndex = (element.selectedIndex + (left ? -1 : 1) + element.length) % element.length;
              element.dispatchEvent(new Event('change', { bubbles: true }));
            } else move(left ? -1 : 1);
          }
        }
        if (state.accept && !previous.accept) {
          const list = controls();
          const active = document.activeElement as HTMLElement;
          const intended = list.includes(active) ? active : list.find((element) => element.hasAttribute('data-gamepad-default'));
          (intended ?? list[0])?.click();
        }
      }
    }

    frame = window.requestAnimationFrame(poll);
    return () => window.cancelAnimationFrame(frame);
  }, [inMenu, explorerPicker, onBack]);
}
