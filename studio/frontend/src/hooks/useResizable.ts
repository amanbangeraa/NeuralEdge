/**
 * useResizable — drag-to-resize hook for panels
 */

import { useCallback, useEffect, useRef } from 'react';

interface Options {
  min: number;
  max: number;
  initial: number;
  direction: 'horizontal' | 'vertical';
  onResize: (size: number) => void;
}

export function useResizable({ min, max, initial, direction, onResize }: Options) {
  const sizeRef = useRef(initial);
  const dragging = useRef(false);
  const startPos = useRef(0);
  const startSize = useRef(initial);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    startPos.current = direction === 'horizontal' ? e.clientX : e.clientY;
    startSize.current = sizeRef.current;

    document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
  }, [direction]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const pos = direction === 'horizontal' ? e.clientX : e.clientY;
      const delta = pos - startPos.current;
      const newSize = Math.min(max, Math.max(min, startSize.current + delta));
      sizeRef.current = newSize;
      onResize(newSize);
    };

    const onUp = () => {
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [direction, min, max, onResize]);

  return { onMouseDown };
}
