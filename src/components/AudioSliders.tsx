export interface AudioLevels {
  music: number;
  effects: number;
}

export function AudioSliders({ levels, onChange }: { levels: AudioLevels; onChange: (levels: AudioLevels) => void }) {
  return (
    <div className="deepsee-audio">
      {(['music', 'effects'] as const).map((channel) => (
        <label key={channel}>
          <span>{channel === 'music' ? 'Music' : 'Effects'}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(levels[channel] * 100)}
            onChange={(event) => onChange({ ...levels, [channel]: event.currentTarget.valueAsNumber / 100 })}
          />
        </label>
      ))}
    </div>
  );
}
