import { useEffect } from 'react';

interface LoadingScreenProps {
  open: boolean;
  speciesName: string;
  originName: string;
  onComplete: () => void;
}

export function LoadingScreen({ open, speciesName, originName, onComplete }: LoadingScreenProps) {
  useEffect(() => {
    if (!open) return;

    const timer = window.setTimeout(onComplete, 3600);
    const onKeyDown = (event: KeyboardEvent) => {
      if (['Enter', 'Space', 'Escape'].includes(event.code)) {
        event.preventDefault();
        onComplete();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onComplete]);

  if (!open) return null;

  return (
    <section className="dive-intro" aria-label="Dive introduction" data-testid="loading-screen">
      <div>
        <p>{originName}</p>
        <h2>{speciesName}</h2>
      </div>
      <button type="button" className="deepsee-secondary" data-gamepad-default data-testid="skip-loading-btn" onClick={onComplete}>
        Skip intro
      </button>
    </section>
  );
}
