import { useLayoutEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';

type Props = { label: string; busy: boolean; round: boolean };

const cross = { duration: 330, easing: 'cubic-bezier(.5,0,.5,1)' };

// The submit button of a stepped form. Its arrow waits left of the label. On submit it runs across
// the label, which falls back and vanishes behind it. The next label then comes in from the right and
// the arrow takes its place again, or the button closes into a loading circle around it.
export default function StepButton({ label, busy, round }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);
  const last = useRef<{ label: string; arrow: number; text: number; half: number; round: boolean }>(undefined);

  useLayoutEffect(() => {
    if (!button.current || !text.current || !arrow.current) return;
    // Positions are those at rest, so drop whatever is still moving.
    [arrow.current, text.current].forEach(node => node.getAnimations().forEach(animation => animation.cancel()));
    const box = button.current.getBoundingClientRect();
    // Measured from the middle, because the button narrows towards it.
    const middle = (rect: DOMRect) => rect.left + rect.width / 2 - box.left - box.width / 2;
    const words = text.current.getBoundingClientRect();
    const previous = last.current;
    const now = last.current = { label, round, arrow: middle(arrow.current.getBoundingClientRect()), text: middle(words), half: words.width / 2 };
    if (!previous || (previous.label === label && previous.round === round)
      || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const at = (place: number) => `translateX(${place - now.arrow}px)`;
    const arrive = (delay: number) => text.current!.animate([
      { opacity: 0, transform: 'translateX(64px)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 360, delay, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });

    if (previous.round) {
      if (round) return;
      // The answer was wrong: the circle opens into the button again.
      arrow.current.animate([{ transform: at(previous.arrow) }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.3,.7,.2,1)' });
      arrive(80);
      return;
    }

    const end = previous.text + previous.half;
    const out = round ? end + 16 : box.width / 2 + 20;
    arrow.current.animate(round ? [
      { transform: at(previous.arrow), easing: cross.easing },
      { transform: at(out), offset: .5, easing: 'cubic-bezier(.3,0,.3,1)' },
      // Back in the middle before the closing sides reach it.
      { transform: 'none', offset: .7 },
      { transform: 'none' },
    ] : [
      { transform: at(previous.arrow), easing: cross.easing },
      { transform: at(out), offset: .5 },
      // Out at the right, back in from the left.
      { transform: at(-out), offset: .5, easing: 'cubic-bezier(.2,.7,.2,1)' },
      { transform: 'none' },
    ], { duration: cross.duration * 2 });
    if (!round) arrive(cross.duration - 50);

    button.current.querySelectorAll('.step-old').forEach(node => node.remove());
    const old = document.createElement('span');
    old.className = 'step-old';
    old.ariaHidden = 'true';
    old.textContent = previous.label;
    button.current.append(old);
    // The label is wiped exactly where the arrow is, while it drifts back.
    const drift = 22;
    const progress = (place: number) => Math.min(1, Math.max(0, (place - previous.arrow) / (out - previous.arrow)));
    const start = progress(previous.text - previous.half);
    const done = progress(end - drift);
    const place = (shift: number) => `translate(calc(-50% + ${previous.text - shift}px),-50%)`;
    const exit = old.animate([
      { transform: place(0), clipPath: 'inset(0 0 0 0)', opacity: 1 },
      { transform: place(drift * start), clipPath: 'inset(0 0 0 0)', opacity: 1, offset: start },
      { transform: place(drift), clipPath: 'inset(0 0 0 100%)', opacity: .5, offset: done },
      { transform: place(drift), clipPath: 'inset(0 0 0 100%)', opacity: 0 },
    ], { ...cross, fill: 'forwards' });
    exit.onfinish = exit.oncancel = () => old.remove();
  }, [label, round]);

  return <button type="submit" ref={button} className="step-button" aria-label={label} aria-busy={busy} aria-disabled={busy || undefined} data-round={round || undefined}>
    <span className="step-arrow" ref={arrow} aria-hidden="true"><ArrowRight size={18}/><i/></span>
    <span className="step-label" ref={text}>{label}</span>
  </button>;
}
