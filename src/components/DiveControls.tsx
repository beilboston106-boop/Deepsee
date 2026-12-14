import { ArrowDown, ArrowUp, Flashlight } from 'lucide-react';
import type { WorldEngineHandle, HudTelemetry } from '../engine/OceanWorldCanvas';
import { FOOD_LABELS } from '../world/wildlife';

interface DiveControlsProps {
  telemetry: HudTelemetry;
  engine: React.RefObject<WorldEngineHandle | null>;
}

export function DiveControls({ telemetry, engine }: DiveControlsProps) {
  const life = telemetry.wildlife;
  const verticalLabel = telemetry.verticalSpeedMps > 0.3 ? 'Rising' : telemetry.verticalSpeedMps < -0.3 ? 'Descending' : '';
  const directions = [
    { label: 'Rise', key: 'W', arrow: '↑', shortcut: 'ArrowUp', edge: 'RB', value: 1, Icon: ArrowUp },
    { label: 'Dive', key: 'S', arrow: '↓', shortcut: 'ArrowDown', edge: 'LB', value: -1, Icon: ArrowDown },
  ];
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
        {directions.map(({ label, key, arrow, shortcut, edge, value, Icon }) => (
          <button
            key={label}
            type="button"
            className="dive-button"
            aria-label={`Hold to ${label.toLowerCase()}`}
            aria-keyshortcuts={`${key} ${shortcut}`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              engine.current?.setVerticalInput(value);
            }}
            onPointerUp={() => engine.current?.setVerticalInput(0)}
            onPointerCancel={() => engine.current?.setVerticalInput(0)}
            onLostPointerCapture={() => engine.current?.setVerticalInput(0)}
            onKeyDown={(event) => {
              if (event.key !== ' ' && event.key !== 'Enter') return;
              event.preventDefault();
              engine.current?.setVerticalInput(value);
            }}
            onKeyUp={() => engine.current?.setVerticalInput(0)}
            onBlur={() => engine.current?.setVerticalInput(0)}
          >
            <Icon size={17} /> {label} <kbd>{key} / {arrow} / {edge}</kbd>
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
