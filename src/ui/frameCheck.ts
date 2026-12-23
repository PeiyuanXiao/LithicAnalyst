import { NORMAL_FRAME } from '../compute/normalFrame';
import { fmtNum } from '../core/format';
import type { AppApi } from './appApi';
import { segmented } from './controls';
import { h, icon, ICONS } from './dom';
import { t } from './i18n';
import { tips } from './tooltip';

/**
 * Whether the specimen frame puts the right face and the right end first. For a frame made by a computation: which face and which end it
 * is, what that rests on, and the others a click away; for any other frame two buttons that turn it. And the user's word that it is right.
 * Shared by the orientation card (`prefix` "frame") and the grid's part of the GM card ("gm-frame").
 */
export interface FrameCheck {
  /** Labels and controls in turn, for a grid of two columns: the front, the top, the evidence. */
  rows: HTMLElement[];
  confirm: HTMLButtonElement;
  /** "To check" or "Checked" (hidden: no frame). */
  pill: HTMLElement;
  refresh: () => void;
}

export function frameCheck(api: AppApi, prefix: string): FrameCheck {
  const row = (label: string, ...controls: HTMLElement[]) => [h('span', { class: 'ctl-label' }, label), h('div', { class: 'frame-check' }, ...controls)];
  // what is pressed is the frame as it is now: a press on the other one turns it, on the same one does nothing
  let now = { front: '', top: '' };
  const front = segmented(`${prefix}-front`, null, [{ value: 'more', label: t('frame.front.more') }, { value: 'less', label: t('frame.front.less') }], '', (v) => v !== now.front && api.flipFrame());
  const top = segmented(`${prefix}-top`, null, [{ value: 'narrow', label: t('frame.top.narrow') }, { value: 'wide', label: t('frame.top.wide') }], '', (v) => v !== now.top && api.turnFrame(180));
  front.el.setAttribute('aria-label', t('frame.front'));
  top.el.setAttribute('aria-label', t('frame.top'));
  const button = (id: string, ic: string, label: string, onclick: () => void) => h('button', { type: 'button', class: 'btn btn-sm', id: `${prefix}-${id}`, onclick }, icon(ic), h('span', {}, label)) as HTMLButtonElement;
  const flip = button('flip', ICONS.flip, t('frame.flip'), () => api.flipFrame());
  const over = button('upside-down', ICONS.swap, t('frame.upsideDown'), () => api.turnFrame(180));
  const convexity = h('span', { id: `${prefix}-convexity` }), between = h('span', {}, ' · '), below = h('span', { id: `${prefix}-centroid` });
  for (const el of [convexity, below]) tips.attach(el, () => (el.classList.contains('is-small') ? { label: t('frame.small') } : null));
  const evidence = row(t('frame.evidence'), h('span', { class: 'frame-evidence', id: `${prefix}-evidence` }, convexity, between, below));
  const confirm = h('button', { type: 'button', class: 'btn btn-primary btn-sm', id: `${prefix}-confirm`, onclick: () => api.confirmFrame() }, t('frame.confirm')) as HTMLButtonElement;
  const pill = h('span', { class: 'pill', id: `${prefix}-checked`, hidden: true });
  const say = (el: HTMLElement, text: string, small: boolean) => {
    el.textContent = text;
    el.classList.toggle('is-small', small);
  };
  const refresh = () => {
    const f = api.store.state.specimen.frame;
    const shown = api.frameEvidence();
    const e = shown?.evidence ?? null;
    // (a mesh with one face only has nothing to tell its front by)
    const byFront = !!shown && !(e && e.convexity === null);
    now = { front: e?.convexity == null ? '' : e.convexity < 0 ? 'less' : 'more', top: !e ? '' : e.below < 0 ? 'wide' : 'narrow' };
    front.el.hidden = !byFront;
    flip.hidden = byFront;
    top.el.hidden = !shown;
    over.hidden = !!shown;
    front.set(now.front);
    top.set(now.top);
    for (const b of [flip, over]) b.disabled = !f;
    for (const el of evidence) el.hidden = !e;
    evidence[1].classList.toggle('is-stale', !!shown?.pending);
    const share = (v: number) => `${fmtNum(100 * Math.abs(v), 1)}%`;
    say(convexity, e?.convexity == null ? '' : t('frame.convexity', { v: share(e.convexity) }), e?.convexity != null && Math.abs(e.convexity) < NORMAL_FRAME.CONVEXITY_SMALL);
    between.hidden = e?.convexity == null;
    say(below, e ? t(e.below < 0 ? 'frame.centroidAbove' : 'frame.centroidBelow', { v: share(e.below) }) : '', !!e && Math.abs(e.below) < NORMAL_FRAME.CENTROID_SMALL);
    confirm.disabled = !f || f.checked;
    pill.hidden = !f;
    pill.textContent = f ? t(f.checked ? 'frame.checked' : 'frame.toCheck') : '';
    pill.classList.toggle('pill-warn', !!f && !f.checked);
    pill.classList.toggle('pill-ok', !!f?.checked);
  };
  return { rows: [...row(t('frame.front'), front.el, flip), ...row(t('frame.top'), top.el, over), ...evidence], confirm, pill, refresh };
}
