import { useCallback, useRef, type RefObject } from 'react';

// Rows marked data-row rise in one after another, and slide when the list around them changes.
// Call the result from a layout effect. Pass false to record positions without moving anything.
export function useRowMotion(rows: RefObject<HTMLElement | null>) {
  const positions = useRef(new Map<string, number>());
  return useCallback((animate = true) => {
    if (!rows.current) return;
    const previous = positions.current;
    const next = new Map<string, number>();
    const motion = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let enteringRows = 0;
    rows.current.querySelectorAll<HTMLElement>('[data-row]').forEach(row => {
      const id = row.dataset.row!;
      const top = row.offsetTop;
      next.set(id, top);
      if (!motion) return;
      const before = previous.get(id);
      if (before === top) return;
      const entering = before === undefined;
      const offset = entering ? 15 : before - top;
      // Stagger only newly inserted rows, restarting for each batch. Long lists do not keep anyone waiting.
      const order = entering ? Math.min(enteringRows++, 14) : 0;
      const delay = Math.min(order, 6) * 110 + Math.max(0, order - 6) * 40;
      row.animate([
        { transform: 'translateY(' + offset + 'px)', opacity: entering ? 0 : 1 },
        { transform: 'translateY(0)', opacity: 1 }
      ], {
        duration: entering ? 440 : 260, delay,
        easing: 'cubic-bezier(.22,.75,.2,1)', fill: 'backwards'
      });
    });
    positions.current = next;
  }, [rows]);
}
