/**
 * The shell's appearance: light or dark, as `<html data-theme>`. The choice is kept in
 * localStorage; without one the system's preference is followed. index.html sets it
 * before the first frame with the same rule (an inline script); `initTheme` covers hosts
 * that drop that script.
 */
import { STORAGE } from '../io/storage';

export type Theme = 'light' | 'dark';

const KEY = `${STORAGE}theme`;
const listeners = new Set<(t: Theme) => void>();

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function system(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function initTheme(): void {
  const t = document.documentElement.dataset.theme;
  if (t !== 'light' && t !== 'dark') document.documentElement.dataset.theme = saved() ?? system();
}

export function setTheme(next: Theme): void {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable: the choice lasts for this page */
  }
  for (const fn of listeners) fn(next);
}

export const toggleTheme = (): void => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

export function onThemeChange(fn: (t: Theme) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * The soft circle that brings the other theme in: its length and easing; the share of its radius that is solid (the mask's
 * radial gradient fades out beyond it); and its radius at the start (px).
 */
export const THEME_SWITCH = { MS: 300, EASING: 'cubic-bezier(.2,.7,.2,1)', SOLID: 0.6, START_PX: 6 } as const;

/**
 * The mask's square at the start and at the end, centred on (x, y) in a window `w` × `h`: from `START_PX` to `Rm` = R / SOLID + 2,
 * R the distance to the farthest corner, so that at the end the solid middle covers the whole window.
 */
export function themeMask(x: number, y: number, w: number, h: number): { R: number; Rm: number; size: [string, string]; position: [string, string] } {
  const R = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const Rm = R / THEME_SWITCH.SOLID + 2;
  const r0 = THEME_SWITCH.START_PX;
  return {
    R,
    Rm,
    size: [`${2 * r0}px ${2 * r0}px`, `${2 * Rm}px ${2 * Rm}px`],
    position: [`${x - r0}px ${y - r0}px`, `${x - Rm}px ${y - Rm}px`],
  };
}

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition(): void;
}

type DocumentWithTransitions = Document & { startViewTransition?: (update: () => void) => ViewTransitionLike };

/** The transition running, and the theme it goes to (its update may not have run yet). */
let running: { transition: ViewTransitionLike; to: Theme } | null = null;

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The other theme, coming in as a soft-edged circle (a radial mask, see styles.css) that grows from the middle of `button`
 * until it covers the window (a view transition). Without view transitions, or with reduced motion, it changes at once.
 * A second press while the circle grows ends that one where it is going and starts again from the new state.
 */
export function toggleThemeFrom(button: Element | null): void {
  const doc = document as DocumentWithTransitions;
  const from = running?.to ?? getTheme();
  const next: Theme = from === 'dark' ? 'light' : 'dark';
  running?.transition.skipTransition();
  running = null;
  if (typeof doc.startViewTransition !== 'function' || reducedMotion()) {
    setTheme(next);
    return;
  }
  const w = window.innerWidth, hgt = window.innerHeight;
  const r = button?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : w / 2;
  const y = r ? r.top + r.height / 2 : 0;
  const mask = themeMask(x, y, w, hgt);
  const transition = doc.startViewTransition(() => {
    // (a press while it waited has moved on: this update still runs, to the theme it was for)
    setTheme(next);
  });
  const mine = { transition, to: next };
  running = mine;
  let circle: Animation | null = null;
  transition.ready
    .then(() => {
      circle = doc.documentElement.animate(
        { maskSize: mask.size, maskPosition: mask.position, WebkitMaskSize: mask.size, WebkitMaskPosition: mask.position } as PropertyIndexedKeyframes,
        { duration: THEME_SWITCH.MS, easing: THEME_SWITCH.EASING, pseudoElement: '::view-transition-new(root)', fill: 'both' },
      );
    })
    .catch(() => {
      /* skipped before it was ready */
    });
  transition.finished
    .catch(() => {})
    .finally(() => {
      if (running === mine) running = null;
      // filled forwards, the finished circle would stay on <html> for good (and over the next switch's start): the pseudo-element is gone now
      circle?.cancel();
    });
}
