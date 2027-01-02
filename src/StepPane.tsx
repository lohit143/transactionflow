import { Component, createRef, type ReactNode } from 'react';

type Props = { step: string; name: string; focus?: boolean; children?: ReactNode };
type Before = { height: number; focused: boolean; leaving?: HTMLElement };

const timing = { duration: 440, easing: 'cubic-bezier(.3,.7,.2,1)' };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Clips only what grows or shrinks, and leaves room at the sides for focus rings.
const clip = 'inset(0 -8px)';

// Part of a form that changes with the step. It opens and closes in place, so the fields
// and the button around it stay the same elements and simply move out of the way.
export default class StepPane extends Component<Props> {
  box = createRef<HTMLDivElement>();
  content = createRef<HTMLDivElement>();
  resize?: Animation;
  target = 0;

  componentDidMount() {
    this.target = this.content.current?.offsetHeight ?? 0;
  }

  componentWillUnmount() {
    this.resize?.cancel();
  }

  // The content being left is copied before React replaces it.
  getSnapshotBeforeUpdate(previous: Props): Before {
    const box = this.box.current;
    const content = this.content.current;
    const active = document.activeElement;
    const before: Before = {
      height: box?.getBoundingClientRect().height ?? 0,
      focused: active === document.body || !!box?.closest('form')?.contains(active),
    };
    if (previous.step !== this.props.step && content?.childElementCount && !still()) {
      const copy = content.cloneNode(true) as HTMLElement;
      copy.dataset.leaving = '';
      copy.inert = true;
      copy.setAttribute('aria-hidden', 'true');
      // The copy must not take part in the form, its labels or its submitted values.
      copy.querySelectorAll('[id],[for],[name]').forEach(node => ['id', 'for', 'name'].forEach(name => node.removeAttribute(name)));
      copy.querySelectorAll<HTMLInputElement>('input[type=password]').forEach(input => { input.value = '•'.repeat(input.value.length); });
      before.leaving = copy;
    }
    return before;
  }

  componentDidUpdate(previous: Props, _state: unknown, before: Before) {
    const box = this.box.current;
    const content = this.content.current;
    if (!box || !content) return;
    const height = content.offsetHeight;
    if (height !== this.target) {
      this.target = height;
      this.resize?.cancel();
      if (!still()) this.resize = box.animate([
        { height: before.height + 'px', clipPath: clip },
        { height: height + 'px', clipPath: clip },
      ], timing);
    }
    if (previous.step === this.props.step) return;

    if (this.props.focus && before.focused && !content.contains(document.activeElement))
      (content.querySelector<HTMLInputElement>('input:not([readonly])')
        ?? box.closest('form')?.querySelector<HTMLInputElement>('#email:not([readonly])'))?.focus({ preventScroll: true });
    if (still()) return;
    box.querySelectorAll('[data-leaving]').forEach(node => node.remove());
    content.animate([{ opacity: 0 }, { opacity: 0, offset: .24 }, { opacity: 1 }], timing);
    const { leaving } = before;
    if (!leaving) return;
    box.append(leaving);
    const exit = leaving.animate([{ opacity: 1 }, { opacity: 0, offset: .28 }, { opacity: 0 }], { ...timing, fill: 'forwards' });
    exit.onfinish = exit.oncancel = () => leaving.remove();
  }

  render() {
    return <div className="step-pane" data-pane={this.props.name} ref={this.box}>
      <div className="step-content" key={this.props.step} ref={this.content}>{this.props.children}</div>
    </div>;
  }
}
