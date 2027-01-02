import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

const closed = 'tf-login-closed';
const root = document.documentElement;
const animated = () => !!document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = (time: number) => new Promise(done => setTimeout(done, time));

// Where the circle sits, and how far it must reach to cover the whole page.
function placeCircle(button: HTMLElement) {
  const rect = button.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const reach = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)));
  const radius = rect.height / 2;
  root.style.setProperty('--circle-at', `${x}px ${y}px`);
  root.style.setProperty('--circle-small', `${radius}px`);
  root.style.setProperty('--circle-full', `${reach}px`);
  root.style.setProperty('--circle-scale', String(reach / radius));
}

// Opens the signed-in app out of the login button once it has closed into a circle.
export async function openFromButton(apply: () => void) {
  const button = document.querySelector<HTMLElement>('.step-button');
  if (!button || !animated()) return apply();
  // A background tab pauses animations, so never wait on them for long.
  await Promise.race([
    Promise.allSettled(button.getAnimations().map(animation => animation.finished)),
    pause(750),
  ]);
  placeCircle(button);
  root.dataset.enter = '';
  const transition = document.startViewTransition(() => {
    flushSync(apply);
    window.scrollTo(0, 0);
  });
  transition.ready.catch(() => {});
  void transition.finished.finally(() => delete root.dataset.enter);
  await transition.updateCallbackDone;
}

// The way out: the app closes into the circle, which then opens into the login button.
export function closeIntoButton(apply: () => void) {
  if (!animated()) return apply();
  root.dataset.exit = '';
  const transition = document.startViewTransition(async () => {
    flushSync(apply);
    window.scrollTo(0, 0);
    // The login screen appears once the local accounts are read. Frames are held until then.
    let button = document.querySelector<HTMLElement>('.step-button');
    for (let tries = 0; !button && tries < 80; tries++) {
      await pause(15);
      button = document.querySelector<HTMLElement>('.step-button');
    }
    if (button) placeCircle(button);
    else transition.skipTransition();
  });
  transition.ready.catch(() => {});
  void transition.finished.catch(() => {}).finally(() => {
    delete root.dataset.exit;
    window.dispatchEvent(new Event(closed));
  });
}

function subscribe(update: () => void) {
  window.addEventListener(closed, update);
  return () => window.removeEventListener(closed, update);
}

// True while the app is closing into the login button, which stays a circle until then.
export const useClosing = () => useSyncExternalStore(subscribe, () => root.dataset.exit !== undefined);
