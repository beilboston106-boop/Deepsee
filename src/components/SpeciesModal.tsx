import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SpeciesPreview } from '../engine/SpeciesPreview';
import { MARINE_SPECIES, MarineSpecies } from '../world/species';
import { EXPLORER_NOTES } from '../world/explorerNotes';

interface SpeciesModalProps {
  open: boolean;
  activeSpeciesId: string;
  action: 'Dive' | 'Switch explorer';
  onSelect: (species: MarineSpecies) => void;
  onClose: () => void;
}

export function SpeciesModal(props: SpeciesModalProps) {
  return props.open ? <ExplorerPicker {...props} /> : null;
}

function ExplorerPicker({ activeSpeciesId, action, onSelect, onClose }: SpeciesModalProps) {
  const [index, setIndex] = useState(() => Math.max(0, MARINE_SPECIES.findIndex((entry) => entry.id === activeSpeciesId)));
  const dialog = useRef<HTMLDialogElement>(null);
  const species = MARINE_SPECIES[index];
  const notes = EXPLORER_NOTES[species.id];

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function browse(direction: number) {
    setIndex((current) => (current + direction + MARINE_SPECIES.length) % MARINE_SPECIES.length);
  }

  return (
    <dialog
      ref={dialog}
      className="explorer-picker"
      aria-label="Choose your explorer"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          browse(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <header className="explorer-heading">
        <p>Choose your explorer</p>
        <button type="button" className="explorer-icon" aria-label="Close explorer picker" onClick={onClose}><X size={21} /></button>
      </header>
      <div className="explorer-stage">
        <SpeciesPreview species={species} />
        <button type="button" className="explorer-icon explorer-arrow explorer-arrow-left" onClick={() => browse(-1)} aria-label="Previous explorer"><ChevronLeft /></button>
        <button type="button" className="explorer-icon explorer-arrow explorer-arrow-right" onClick={() => browse(1)} aria-label="Next explorer"><ChevronRight /></button>
      </div>
      <footer className="explorer-footer">
        <div aria-live="polite" aria-atomic="true">
          <h2>{species.name}</h2>
          <p className="explorer-scientific">{species.id === 'diver' ? 'Human free-diver' : species.scientificName}</p>
        </div>
        <div className="explorer-notes">
          <p><strong>Habitat</strong> {notes.habitat}</p>
          <p><strong>{species.id === 'diver' ? 'Dive technique' : 'Adaptation'}</strong> {notes.trait}</p>
          {notes.source && <a href={notes.source} target="_blank" rel="noreferrer" aria-label={'Read more about ' + species.name}>Species guide ↗</a>}
        </div>
        <button type="button" className="deepsee-primary explorer-confirm" data-start={action === 'Dive' ? 'true' : undefined} onClick={() => {
          onSelect(species);
          onClose();
        }}>{action}</button>
      </footer>
    </dialog>
  );
}
