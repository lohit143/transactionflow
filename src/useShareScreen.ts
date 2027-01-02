import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

const atShare = () => location.hash === '#sharing';
const shareIcon = () => document.querySelector<HTMLElement>('.share-trigger');
let latest: ViewTransition | undefined;

// The share screen grows out of its header icon and shrinks back into it.
// Every route in or out (icon, back link, Escape, browser back) goes through here.
export function useShareScreen() {
  const [sharing, setSharing] = useState(atShare);
  const shown = useRef(sharing);

  const show = useCallback((next: boolean, animate = true) => {
    if (shown.current === next) return;
    shown.current = next;
    const apply = () => {
      flushSync(() => setSharing(next));
      if (!next) shareIcon()?.focus({ preventScroll: true });
    };
    // The icon is hidden inside a shared space, so there is nothing to grow from.
    if (!animate || !document.startViewTransition || !shareIcon()?.getClientRects().length
      || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();

    const root = document.documentElement;
    root.dataset.share = next ? 'opening' : 'closing';
    const transition = latest = document.startViewTransition(() => {
      apply();
      const icon = shareIcon()?.getBoundingClientRect();
      if (icon) root.style.setProperty('--share-origin', `${icon.left + icon.width / 2}px ${icon.top + icon.height / 2}px`);
    });
    transition.ready.catch(() => {});
    void transition.finished.finally(() => {
      if (latest === transition) delete root.dataset.share;
    });
  }, []);

  useEffect(() => {
    const navigate = () => show(atShare());
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [show]);

  const openSharing = useCallback(() => {
    history.pushState({ fromLedger: true }, '', '#sharing');
    show(true);
  }, [show]);

  const closeSharing = useCallback((animate = true) => {
    if (history.state?.fromLedger) return history.back();
    history.replaceState(null, '', location.pathname + location.search);
    show(false, animate);
  }, [show]);

  return { sharing, openSharing, closeSharing };
}
