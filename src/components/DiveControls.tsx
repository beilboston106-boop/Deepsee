import { ArrowDown, ArrowUp, Flashlight, Waves } from 'lucide-react';
import { useEffect } from 'react';
import type { WorldEngineHandle, HudTelemetry } from '../engine/OceanWorldCanvas';
import { FOOD_LABELS } from '../world/wildlife';

interface DiveControlsProps {
  telemetry: HudTelemetry;
  engine: React.RefObject<WorldEngineHandle | null>;
}

export function DiveControls({ telemetry, engine }: DiveControlsProps) {
  useEffect(() => {
    const world = engine.current;
    return () => {
      world?.setSwimInput('forward', 0);
      world?.setSwimInput('ascend', 0);
    };
  }, [engine]);

  const life = telemetry.wildlife;
  const verticalLabel = telemetry.verticalSpeedMps > 0.3 ? 'Rising' : telemetry.verticalSpeedMps < -0.3 ? 'Descending' : '';
  const directions = [
    { label: 'Swim', keys: 'Z', shortcuts: 'Z', axis: 'forward', value: 1, Icon: Waves },
    { label: 'Rise', keys: 'W / ↑ / RB', shortcuts: 'W ArrowUp', axis: 'ascend', value: 1, Icon: ArrowUp },
    { label: 'Dive', keys: 'S / ↓ / LB', shortcuts: 'S ArrowDown', axis: 'ascend', value: -1, Icon: ArrowDown },
  ] as const;
  return (
    <>
      {life && (
        <div className="wildlife-hud">
          <div className="wildlife-energy">
            <label htmlFor="wildlife-energy">Energy</label>
            <meter id="wildlife-energy" min={0} max={100} value={life.energy} />
            <span>{life.energy}%</span>
          </div>
          <p>{life.threat === 'chasing' ? <strong className="predator-warning">Predator pursuing</strong>
            : life.threat === 'nearby' ? 'Predator nearby'
              : `Food · ${FOOD_LABELS[life.diet]}`}</p>
          {life.canSpawn && life.spawnReady && (
            <button type="button" onClick={() => engine.current?.interact()} className="dive-button">
              {life.partnerNearby ? 'Spawn' : 'Find your partner'} <kbd>R / X</kbd>
            </button>
          )}
          {life.spawned > 0 && <p>Spawns · {life.spawned}</p>}
        </div>
      )}
      <div className="dive-controls">
        {verticalLabel && <span className="dive-direction-status" aria-hidden="true">{verticalLabel}</span>}
        {directions.map(({ label, keys, shortcuts, axis, value, Icon }) => (
          <button
            key={label}
            type="button"
            className="dive-button"
            aria-label={`Hold to ${label.toLowerCase()}`}
            aria-keyshortcuts={shortcuts}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              engine.current?.setSwimInput(axis, value);
            }}
            onPointerUp={() => engine.current?.setSwimInput(axis, 0)}
            onPointerCancel={() => engine.current?.setSwimInput(axis, 0)}
            onLostPointerCapture={() => engine.current?.setSwimInput(axis, 0)}
            onKeyDown={(event) => {
              if (event.key !== ' ' && event.key !== 'Enter') return;
              event.preventDefault();
              engine.current?.setSwimInput(axis, value);
            }}
            onKeyUp={(event) => {
              if (event.key === ' ' || event.key === 'Enter') engine.current?.setSwimInput(axis, 0);
            }}
            onBlur={() => engine.current?.setSwimInput(axis, 0)}
          >
            <Icon size={17} /> {label} <kbd>{keys}</kbd>
          </button>
        ))}
        <button
          type="button"
          className="dive-button"
          aria-label="Dive light"
          aria-pressed={telemetry.lampEnabled}
          onClick={() => engine.current?.toggleLamp()}
        >
          <Flashlight size={16} /> Light <kbd>L / Y</kbd>
        </button>
      </div>
    </>
  );
}
