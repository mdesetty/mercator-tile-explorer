import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

const FLOATING_MARGIN = 12;
let savedFloatingPos: { x: number; y: number } | null = null;

function clampFloatingPos(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const maxX = Math.max(FLOATING_MARGIN, window.innerWidth - width - FLOATING_MARGIN);
  const maxY = Math.max(FLOATING_MARGIN, window.innerHeight - height - FLOATING_MARGIN);
  return {
    x: Math.min(Math.max(FLOATING_MARGIN, x), maxX),
    y: Math.min(Math.max(FLOATING_MARGIN, y), maxY),
  };
}

export function useFloatingCard(embedded: boolean, minimized: boolean) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => savedFloatingPos);
  const [isDragging, setIsDragging] = useState(false);

  const overlayRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (embedded) return;

    const clampCurrent = () => {
      const el = overlayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos((prev) => {
        if (!prev) return prev;
        const next = clampFloatingPos(prev.x, prev.y, rect.width, rect.height);
        if (next.x === prev.x && next.y === prev.y) return prev;
        savedFloatingPos = next;
        return next;
      });
    };

    clampCurrent();
    window.addEventListener('resize', clampCurrent);
    return () => window.removeEventListener('resize', clampCurrent);
  }, [embedded, minimized]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (embedded || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    const el = overlayRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.stopPropagation();
    setIsDragging(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clampFloatingPos(
      drag.originX + (e.clientX - drag.startX),
      drag.originY + (e.clientY - drag.startY),
      drag.width,
      drag.height,
    );
    savedFloatingPos = next;
    setPos(next);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (embedded) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    savedFloatingPos = null;
    setPos(null);
  };

  return {
    overlayRef,
    pos,
    isDragging,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onDoubleClick,
    },
  };
}
