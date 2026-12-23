import type { CommandHistory } from '../core/commands';

/**
 * Typing boxes, in one place for all of them (no box does this on its own):
 *
 * - a single-line box (text, number) selects what it holds when it gets the focus, also when clicked into;
 *   Enter leaves it (its own Enter, if it has one, comes first); Esc puts back what it held and leaves it, and the data with it:
 *   what it did meanwhile is undone, so Esc adds no step to the history;
 * - the notes (a text area): Enter is a new line, Ctrl+Enter (Cmd+Enter) or Esc leaves;
 * - a box drawn anew while it had the focus (its section rebuilt) gets the focus back (`keepFocus`), and a press whose control was
 *   drawn anew before it was let go goes to the control drawn in its place (`keepPresses`), so the first click is not lost.
 *
 * The app's key handler hands the keys of a box to `Boxes.key`; a box that stops its keys itself (the custom type box) keeps them.
 */

/** A box typed into on one line: text, number and the like (not check boxes, radios, ranges, buttons or files). */
export function isLineBox(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && !NOT_TYPED.has(el.type);
}

const NOT_TYPED = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'hidden', 'image']);

/** A box typed into: one line, or the notes. */
export const isTextBox = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement => isLineBox(el) || el instanceof HTMLTextAreaElement;

/** A box being given the focus back after it was drawn anew: it is not entered afresh. */
let restoring: Element | null = null;

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isField = (el: Element | null): el is Field => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

/** Where the caret or the selection of a box is (null: the box has none to read, as a number box). */
function selectionOf(el: Field): [number, number, 'forward' | 'backward' | 'none'] | null {
  if (el instanceof HTMLSelectElement) return null;
  try {
    return el.selectionStart === null || el.selectionEnd === null ? null : [el.selectionStart, el.selectionEnd, el.selectionDirection ?? 'none'];
  } catch {
    return null;
  }
}

export class Boxes {
  /** What the single-line box with the focus held when it got it, and the state of the history then. */
  private entered: { el: HTMLInputElement; value: string; stateId: number } | null = null;

  constructor(private readonly history: () => CommandHistory) {
    let pressed: EventTarget | null = null;
    /** A box just pressed into: its selection is made again when the button is let go (the release would put the caret there). */
    let selectOnUp: HTMLInputElement | null = null;
    document.addEventListener('pointerdown', (e) => (pressed = e.target), true);
    document.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!isLineBox(el)) return;
      if (restoring === el && this.entered) {
        this.entered.el = el;
        return;
      }
      this.entered = { el, value: el.value, stateId: this.history().stateId };
      el.select();
      selectOnUp = pressed === el ? el : null;
    });
    document.addEventListener(
      'mouseup',
      (e) => {
        const el = selectOnUp;
        selectOnUp = null;
        pressed = null;
        if (!el || e.target !== el || document.activeElement !== el) return;
        // what the user dragged over stays as it is
        const sel = selectionOf(el);
        if (sel && sel[0] !== sel[1]) return;
        e.preventDefault();
        el.select();
      },
      true,
    );
  }

  /** A key pressed in a box (the target of `e`). */
  key(e: KeyboardEvent): void {
    const el = e.target;
    // a character being composed (an input method): its Enter and Esc are the method's
    if (!isTextBox(el) || e.isComposing || e.keyCode === 229) return;
    const mod = e.ctrlKey || e.metaKey;
    if (el instanceof HTMLTextAreaElement) {
      if ((mod && (e.key === 'Enter' || e.code === 'NumpadEnter')) || e.key === 'Escape') {
        e.preventDefault();
        el.blur();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      this.restore(el);
      el.blur();
    } else if (e.key === 'Enter' || e.code === 'NumpadEnter') el.blur();
  }

  /** Esc: back to what the box held when it got the focus, and the data with it. */
  private restore(el: HTMLInputElement): void {
    const at = this.entered;
    if (!at || at.el !== el) return;
    // what the box did meanwhile, undone (no step added); null: it was merged into a step from before
    const undone = this.history().revertTo(at.stateId);
    if (el.value === at.value) return;
    el.value = at.value;
    if (undone) return;
    // nothing taken yet (a box that takes its value on change): its own handlers see the old value; merged: they set it again
    el.dispatchEvent(new Event('input', { bubbles: true }));
    if (undone === null) el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * Run `rebuild`; a box inside `roots` that had the focus and was drawn anew (by its id) gets the focus back, with its caret or
 * selection, and is not entered afresh (Esc still puts back what it held when the user entered it).
 */
export function keepFocus(roots: readonly HTMLElement[], rebuild: () => void): void {
  const a = document.activeElement;
  if (!isField(a) || !a.id || !roots.some((r) => r.contains(a))) {
    rebuild();
    return;
  }
  const sel = selectionOf(a);
  rebuild();
  if (a.isConnected) return;
  const again = document.getElementById(a.id);
  if (!isField(again) || again.tagName !== a.tagName) return;
  restoring = again;
  try {
    again.focus({ preventScroll: true });
  } finally {
    restoring = null;
  }
  if (again instanceof HTMLSelectElement) return;
  if (sel) {
    try {
      again.setSelectionRange(sel[0], sel[1], sel[2]);
    } catch {
      // (a box that keeps no selection)
    }
  } else if (isLineBox(again)) again.select();
}

/** What a control is, to know it again when it is drawn anew: its id, else its kind and what it says. */
function signature(el: Element): string {
  if (el.id) return `${el.tagName}#${el.id}`;
  return `${el.tagName}|${el.getAttribute('type') ?? ''}|${el.getAttribute('data-act') ?? ''}|${el.getAttribute('aria-label') ?? ''}|${el.textContent ?? ''}`;
}

const CONTROLS = 'button, input, select, textarea, summary, a[href], [role="button"], [role="radio"], [role="tab"], [role="option"]';
/** The control a press or the focus is on (null: on none). */
export const controlOf = (t: EventTarget | null): Element | null => (t instanceof Element ? t.closest(CONTROLS) : null);

/** The buttons in `el` let go of the focus when pressed with the mouse, so that Enter is then the app's and not that button's again (from the keyboard they keep it). */
export function letGoAfterClick(el: HTMLElement): void {
  el.addEventListener('click', (e) => {
    const a = document.activeElement;
    if (e.detail > 0 && a instanceof HTMLButtonElement && el.contains(a)) a.blur();
  });
}

/**
 * A press whose control was taken out of the page before it was let go — a box the press left took its value, and the section
 * was rebuilt — goes to the control drawn in its place under the pointer: a box gets the focus, anything else the click. The
 * click comes after the browser's own, and only when that did not reach the new control.
 */
export function keepPresses(): void {
  let pressed: { el: Element; sig: string } | null = null;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.button === 0 && e.isPrimary ? controlOf(e.target) : null;
      pressed = el ? { el, sig: signature(el) } : null;
    },
    true,
  );
  document.addEventListener(
    'pointerup',
    (e) => {
      const p = pressed;
      pressed = null;
      if (!p || p.el.isConnected) return;
      const again = controlOf(document.elementFromPoint(e.clientX, e.clientY));
      if (!again || signature(again) !== p.sig) return;
      let reached = false;
      const seen = (ev: Event) => {
        if (again.contains(ev.target as Node)) reached = true;
      };
      window.addEventListener('click', seen, true);
      window.setTimeout(() => {
        window.removeEventListener('click', seen, true);
        if (reached || !again.isConnected) return;
        if (isField(again) && !(again instanceof HTMLInputElement && NOT_TYPED.has(again.type))) {
          again.focus();
          if (isLineBox(again)) again.select();
        } else (again as HTMLElement).click();
      }, 0);
    },
    true,
  );
}
