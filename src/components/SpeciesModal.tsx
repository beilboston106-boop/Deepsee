import { X } from 'lucide-react';
import { kmhToKnots, MARINE_SPECIES, MarineSpecies } from '../world/species';

interface SpeciesModalProps {
  open: boolean;
  activeSpeciesId: string;
  onSelect: (species: MarineSpecies) => void;
  onClose: () => void;
}

export function SpeciesModal({
  open,
  activeSpeciesId,
  onSelect,
  onClose,
}: SpeciesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#020812]/88"
      role="dialog"
      aria-label="Select Marine Species"
    >
      <div className="w-full max-w-4xl rounded-xl border border-cyan-400/25 bg-[#05101f] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-cyan-400/15">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Choose Ocean Explorer
            </h2>
            <p className="text-xs text-slate-400">
              Every marine animal and swimmer moves at its authentic real-world speed across all ocean depths.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Species Selector"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3">
          {MARINE_SPECIES.map((sp) => {
            const active = sp.id === activeSpeciesId;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  onSelect(sp);
                  onClose();
                }}
                className={`text-left p-4 rounded-xl border transition-colors flex flex-col gap-2 ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/15'
                    : 'border-slate-800 bg-[#07172b]/80 hover:border-cyan-400/45'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-white text-base flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full inline-block shrink-0 border border-white/30"
                        style={{ backgroundColor: sp.primaryColor }}
                      />
                      {sp.name}
                    </div>
                    <div className="text-xs text-slate-400 italic">
                      {sp.scientificName} · {sp.category}
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <div className="text-sm font-bold text-cyan-300">
                      {sp.burstSpeedKmh} km/h
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {kmhToKnots(sp.burstSpeedKmh).toFixed(1)} kn
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  {sp.habitatSummary}
                </p>

                <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono-tabular pt-1">
                  <span>Cruise: {sp.cruiseSpeedKmh} km/h</span>
                  <span aria-hidden="true">·</span>
                  <span>Habitat: {sp.maxSafeDepthM.toLocaleString()} m</span>
                  <span aria-hidden="true">·</span>
                  <span>Length: {sp.lengthM} m</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
