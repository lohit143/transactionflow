import { Component, createRef, type ReactNode } from 'react';

type Props = { step: string; order: number; children: ReactNode };
type Before = { height: number; focused: boolean; leaving?: HTMLElement };

const timing = { duration: 380, easing: 'cubic-bezier(.3,.7,.2,1)' };

// A card whose steps slide past each other while its height follows the step on show.
// The child is the step itself and must be keyed by it.
export default class StepSlide extends Component<Props> {
  box = createRef<HTMLDivElement>();
  resize?: Animation;
  target = 0;

  componentDidMount() {
    this.target = this.content()?.offsetHeight ?? 0;
  }

  componentWillUnmount() {
    this.resize?.cancel();
  }

  content() {
    return this.box.current?.querySelector<HTMLElement>(':scope > :not([data-leaving])');
  }

  // The step being left is copied before React replaces it.
  getSnapshotBeforeUpdate(previous: Props): Before {
    const content = this.content();
    const active = document.activeElement;
    const before: Before = {
      height: this.box.current?.getBoundingClientRect().height ?? 0,
      focused: active === document.body || !!content?.contains(active),
    };
    if (previous.step !== this.props.step && content && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const copy = content.cloneNode(true) as HTMLElement;
      copy.dataset.leaving = '';
      copy.inert = true;
      copy.setAttribute('aria-hidden', 'true');
      copy.querySelectorAll('[id],[for],[name]').forEach(node => ['id', 'for', 'name'].forEach(name => node.removeAttribute(name)));
      copy.querySelectorAll<HTMLInputElement>('input[type=password]').forEach(input => { input.value = '•'.repeat(input.value.length); });
      before.leaving = copy;
    }
    return before;
  }

  componentDidUpdate(previous: Props, _state: unknown, before: Before) {
    const box = this.box.current;
    const content = this.content();
    if (!box || !content) return;
    const height = content.offsetHeight;
    if (height !== this.target) {
      this.target = height;
      this.resize?.cancel();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        this.resize = box.animate([{ height: before.height + 'px' }, { height: height + 'px' }], timing);
    }
    if (previous.step === this.props.step) return;

    if (before.focused && !content.contains(document.activeElement))
      content.querySelector<HTMLInputElement>('input:not([readonly])')?.focus({ preventScroll: true });
    const { leaving } = before;
    if (!leaving) return;
    box.querySelectorAll('[data-leaving]').forEach(node => node.remove());
    box.append(leaving);
    const side = this.props.order < previous.order ? -1 : 1;
    content.animate([{ transform: `translateX(${100 * side}%)` }, { transform: 'none' }], timing);
    const exit = leaving.animate([{ transform: 'none' }, { transform: `translateX(${-100 * side}%)` }], { ...timing, fill: 'forwards' });
    exit.onfinish = exit.oncancel = () => leaving.remove();
  }

  render() {
    return <div className="step-slide" ref={this.box}>{this.props.children}</div>;
  }
}
