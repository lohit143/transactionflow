import { flushSync } from 'react-dom';

let latest: ViewTransition | undefined;

// Slide the old tab out and the new one in, in the direction of the tab that was chosen.
export function slideTabs(forward: boolean, apply: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
  const root = document.documentElement;
  latest?.skipTransition();
  root.dataset.slide = forward ? 'next' : 'previous';
  const transition = latest = document.startViewTransition(() => flushSync(apply));
  transition.ready.catch(() => {});
  void transition.finished.finally(() => {
    if (latest !== transition) return;
    delete root.dataset.slide;
    latest = undefined;
  });
}
