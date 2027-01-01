import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

interface AircraftStudioStageProps {
  imageUrl: string;
  modelLabel: string;
  resetNonce?: number;
}

const MAX_TILT_X_DEG = 5;
const MAX_TILT_Y_DEG = 7;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function resetStageVars(el: HTMLDivElement | null): void {
  if (!el) return;
  el.style.setProperty('--tilt-x', '0deg');
  el.style.setProperty('--tilt-y', '0deg');
  el.style.setProperty('--sheen-x', '50%');
  el.style.setProperty('--sheen-y', '42%');
  el.dataset.tilting = 'false';
}

export function AircraftStudioStage({
  imageUrl,
  modelLabel,
  resetNonce = 0,
}: AircraftStudioStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (resetNonce === 0) return;
    resetStageVars(stageRef.current);
  }, [resetNonce]);

  const applyTilt = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el || prefersReducedMotion()) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const rotY = (px - 0.5) * 2 * MAX_TILT_Y_DEG;
    const rotX = (0.5 - py) * 2 * MAX_TILT_X_DEG;

    el.style.setProperty('--tilt-x', `${rotX.toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${rotY.toFixed(2)}deg`);
    el.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`);
    el.dataset.tilting = 'true';
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') {
      e.stopPropagation();
    }
    applyTilt(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' && e.buttons === 0) return;
    applyTilt(e.clientX, e.clientY);
  };

  const handleReset = () => {
    resetStageVars(stageRef.current);
  };

  return (
    <div
      ref={stageRef}
      className="fc-studio-stage"
      data-tilting="false"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handleReset}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') handleReset();
      }}
      onPointerCancel={handleReset}
      onDoubleClick={(e) => {
        e.stopPropagation();
        handleReset();
      }}
    >
      <img
        src={imageUrl}
        alt={`3D studio render of ${modelLabel}`}
        className="fc-studio-img"
        width={768}
        height={432}
        draggable={false}
      />
      <div className="fc-studio-sheen" aria-hidden="true" />
    </div>
  );
}
