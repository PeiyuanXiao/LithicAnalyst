import { FRAME_GRID_PARAMETERS } from '../compute/frameGrid';
import { GM_ANCHORS, gmMissingInputs, gmTotal, ticked, type GmAnchor, type GmDetail } from '../compute/gm';
import { curveLacks, gmLeftOut, gmListable, GM_LIST_PARAMETERS } from '../compute/gmLists';
import { FLAKE_TEMPLATE_PATCHES, gmConfigSummary, GM_TEMPLATE_PARAMETERS, usesTemplate } from '../compute/gmTemplate';
import { setGmConfig } from '../core/actions';
import { PLATFORM_OUTLINE } from '../core/fields';
import { fmtCount } from '../core/format';
import type { GmConfig } from '../core/types';
import type { AppApi } from './appApi';
import { letGoAfterClick } from './boxes';
import { checkbox, iconButton, numRow, plusButton, segmented } from './controls';
import { clear, h, ICONS } from './dom';
import { frameCheck } from './frameCheck';
import { t } from './i18n';
import { tips } from './tooltip';

/**
 * What the card of the points for geometric morphometrics holds, in two layers. The first says what is asked for: each part a line to tick, with how many points it has, or (a core
 * or a generic specimen by the grid) the frame the grid goes by and its rows and columns; then the total, what the open specimen lacks, what is to be checked, and whether the points
 * show. The rest is under "Detailed settings", closed at first: how many points each part has, the lists and the template.
 */
export interface GmCardOptions {
  /** The total in the card's title. */
  count: (n: number) => void;
  /** A curve's and a region's type as the user reads them. */
  curveName: (type: string) => string;
  regionName: (type: string) => string;
  /** What lacks, as the user reads it. */
  lacking: (d: GmDetail) => string;
}

/** A curve of the lists, and a patch. */
type Listed = GmConfig['curves'][number];

/** The kinds of change that can say something new here. */
const KINDS = ['all', 'landmarks', 'curves', 'regions', 'mesh', 'specimen', 'flake', 'frame', 'display'];

export const ANCHOR_NAMES: Record<GmAnchor, string> = { pop: 'landmark.pop', platform_left: 'landmark.platformLeft', platform_right: 'landmark.platformRight' };
const FLAKE_CURVES = ['edge', 'platformOutline'] as const;
const FLAKE_FACES = ['ventral', 'dorsal', 'platform'] as const;

export function gmCard(api: AppApi, body: HTMLElement, o: GmCardOptions): (kind: string) => void {
  const set = (change: Partial<GmConfig>) => setGmConfig(api.store, change);
  const flake = () => api.store.state.specimen.type === 'flake';
  /** A box for a whole number between two others. */
  const numberBox = (id: string, value: number, least: number, most: number, label: string, change: (n: number) => void) => {
    const input = h('input', { id, class: 'ctl-text mono gm-number', type: 'number', min: least, max: most, step: 1, 'aria-label': label }) as HTMLInputElement;
    input.value = String(value);
    input.addEventListener('change', () => {
      const n = Number(input.value);
      if (Number.isInteger(n) && n >= least && n <= most) change(n);
      else input.value = String(value);
    });
    return input;
  };
  /** Rows by columns. */
  const gridBoxes = (id: string, name: string, of: { rows: number; cols: number }, least: number, most: number, change: (next: { rows: number; cols: number }) => void) =>
    h(
      'span',
      { class: 'gm-sizes' },
      numberBox(`${id}-rows`, of.rows, least, most, `${name}: ${t('gm.rows')}`, (rows) => change({ rows, cols: of.cols })),
      '×',
      numberBox(`${id}-cols`, of.cols, least, most, `${name}: ${t('gm.cols')}`, (cols) => change({ rows: of.rows, cols })),
    );
  const heading = (text: string) => h('span', { class: 'ctl-label sub-label' }, text);

  // ------------------------------------------------------------ the first layer

  const method = segmented('gm-core-method', t('gm.coreMethod'), [{ value: 'template', label: t('gm.method.template') }, { value: 'grid', label: t('gm.method.grid') }], 'template', (v) => set({ coreMethod: v as GmConfig['coreMethod'] }));
  // by the grid: the frame, and how many rows and columns
  const frame = frameCheck(api, 'gm-frame');
  const gridSize = h('div', {});
  const byFrame = h('div', { class: 'frame-rows', id: 'gm-core-grid' }, h('span', { class: 'ctl-label' }, t('sec.orientation')), h('div', { class: 'gm-frame-state' }, frame.pill, frame.confirm), ...frame.rows, h('span', { class: 'ctl-label' }, t('gm.rowsCols')), gridSize);
  const automatic = h('button', { type: 'button', class: 'btn btn-sm', id: 'gm-frame-from-normals', onclick: () => api.setFrameFromNormals() }, t('frame.fromNormals')) as HTMLButtonElement;
  const useThis = h('button', { type: 'button', class: 'btn btn-primary btn-sm', id: 'gm-use-this', onclick: () => void api.useAsGmTemplate() }, t('gm.useThis')) as HTMLButtonElement;
  tips.attach(useThis, () => (gmListable(api.store.state) ? null : { label: t('gm.useThis.nothing') }));
  const parts = h('div', { class: 'gm-parts', id: 'gm-parts' });
  const leftOut = h('div', { class: 'gm-left-out', id: 'gm-left-out', hidden: true });
  const total = h('dl', { class: 'num-grid', id: 'gm-summary' });
  tips.attach(total, () => (flake() || usesTemplate(api.store.state.gm, api.store.state.specimen.type) ? { label: t('gm.totalWhy') } : null));
  const incomplete = h('span', { class: 'pill pill-warn', id: 'gm-incomplete', hidden: true }, t('gm.incomplete'));
  const flagged = h('span', { class: 'pill pill-warn', id: 'gm-flagged', hidden: true });
  const pills = h('div', { class: 'gm-pills' }, incomplete, flagged);
  const missing = h('ul', { class: 'gm-missing', id: 'gm-missing' });
  const show = checkbox('gm-show', t('gm.show'), api.display.gmPoints, (on) => api.setDisplay((d) => (d.gmPoints = on), 'gm'));

  /** A part of what is asked for: whether it counts, what it is, how many points it has; and what is wrong with it. */
  const part = (id: string, name: string, points: number, on: boolean, tick: (on: boolean) => void, why: { text: string; warn?: boolean } | null = null) =>
    h(
      'div',
      { class: `gm-part${on ? '' : ' is-off'}` },
      checkbox(`gm-${id}-on`, name || t('gm.none'), on, tick),
      h('span', { class: 'mono gm-count', id: `gm-count-${id}` }, fmtCount(points)),
      why && h('span', { class: `gm-why${why.warn ? ' is-warn' : ''}`, id: `gm-why-${id}` }, why.text),
    );
  const buildParts = (c: GmConfig, uncertain: readonly string[]) => {
    clear(parts);
    /** The items of a list, one replaced. */
    const ticking = <T extends { on: boolean }>(list: readonly T[], i: number, change: (next: T[]) => void) => (on: boolean) => change(list.map((x, k) => (k === i ? { ...x, on } : x)));
    const landmarks = c.landmarks.map((l, i) => part(`landmark-${i}`, l.name, 1, l.on, ticking(c.landmarks, i, (next) => set({ landmarks: next }))));
    const curves = c.curves.map((q, i) => {
      const lacks = curveLacks(q);
      const why = lacks ? { text: t(`gm.curve.no_${lacks}`) } : q.on && uncertain.includes(q.curveType) ? { text: t('gm.uncertain'), warn: true } : null;
      return part(`curve-${i}`, q.curveType && o.curveName(q.curveType), q.count, q.on, ticking(c.curves, i, (next) => set({ curves: next })), why);
    });
    const patches = c.patches.map((p, i) => part(`patch-${i}`, p.regionType && o.regionName(p.regionType), p.count, p.on, ticking(c.patches, i, (next) => set({ patches: next }))));
    const groups: HTMLElement[][] = flake()
      ? [
          GM_ANCHORS.map((a) => part(`fixed-${a}`, t(ANCHOR_NAMES[a]), 1, c.fixed[a], (on) => set({ fixed: { ...c.fixed, [a]: on } }))),
          FLAKE_CURVES.map((k) => part(k, k === 'edge' ? t('gm.edge') : o.curveName(PLATFORM_OUTLINE), (k === 'edge' ? 1 : 3) * c[k].points, c[k].on, (on) => set({ [k]: { ...c[k], on } }))),
          c.surfaceMethod === 'template' ? patches : FLAKE_FACES.map((k) => part(k, t(`gm.${k}`), c[k].rows * c[k].cols, c[k].on, (on) => set({ [k]: { ...c[k], on } }))),
          [...landmarks, ...curves],
        ]
      : [landmarks, curves, patches];
    for (const g of groups) if (g.length) parts.append(h('div', { class: 'gm-group' }, ...g));
  };

  // ------------------------------------------------------------ the details

  const settings = h('div', { class: 'gm-settings' });
  const template = h('div', { class: 'gm-template' });
  const more = h('details', { class: 'fold', id: 'gm-more' }, h('summary', {}, t('gm.more')), settings, template) as HTMLDetailsElement;
  const showSurface = checkbox('gm-show-surface', t('gm.showSurface'), api.display.gmSurface, (on) => api.setDisplay((d) => (d.gmSurface = on), 'gm'));

  /** A choice among what the folder holds, and what the row has now, even if nothing holds it any more. */
  const pick = (id: string, label: string, values: readonly string[], value: string, text: (v: string) => string, change: (v: string) => void) => {
    const options = [...new Set(['', ...values, value])];
    const select = h('select', { id, class: 'ctl-select gm-pick', 'aria-label': label }, ...options.map((v) => h('option', { value: v }, v ? text(v) : t('gm.none')))) as HTMLSelectElement;
    select.value = value;
    select.addEventListener('change', () => change(select.value));
    return select;
  };
  /** Up, down and away: the order of a list is the order of the export. */
  const rowTools = <T,>(id: string, list: readonly T[], i: number, change: (next: T[]) => void) => {
    const moved = (to: number) => {
      const next = [...list];
      const [x] = next.splice(i, 1);
      next.splice(to, 0, x);
      change(next);
    };
    return h(
      'span',
      { class: 'gm-row-tools' },
      iconButton(ICONS.up, t('gm.up'), () => moved(i - 1), { id: `${id}-up`, disabled: i === 0 }),
      iconButton(ICONS.down, t('gm.down'), () => moved(i + 1), { id: `${id}-down`, disabled: i === list.length - 1 }),
      iconButton(ICONS.close, t('gm.remove'), () => change(list.filter((_, k) => k !== i)), { id: `${id}-remove` }),
    );
  };
  const buildSettings = (c: GmConfig, found: ReturnType<AppApi['gmCandidates']>) => {
    clear(settings);
    const own = flake();
    const byTemplate = usesTemplate(c, api.store.state.specimen.type);
    if (own) {
      const most = 500;
      const sizes = (label: string, box: HTMLElement) => h('div', { class: 'gm-item' }, h('span', { class: 'ctl-label' }, label), box);
      settings.append(
        segmented('gm-method', t('gm.method'), [{ value: 'grid', label: t('gm.method.grid') }, { value: 'template', label: t('gm.method.template') }], c.surfaceMethod, (v) => {
          const surfaceMethod = v as GmConfig['surfaceMethod'];
          set(surfaceMethod === 'template' && !c.patches.length ? { surfaceMethod, patches: FLAKE_TEMPLATE_PATCHES() } : { surfaceMethod });
        }).el,
        heading(t('gm.howMany')),
        ...FLAKE_CURVES.map((k) => sizes(t(`gm.${k}`), numberBox(`gm-${k}-points`, c[k].points, 2, most, t(`gm.${k}`), (points) => set({ [k]: { ...c[k], points } })))),
        ...(byTemplate ? [] : FLAKE_FACES.map((k) => sizes(t(`gm.${k}`), gridBoxes(`gm-${k}`, t(`gm.${k}`), c[k], 1, most, (next) => set({ [k]: { ...c[k], ...next } }))))),
      );
    }

    // the landmarks and the curves; a flake's besides its own, which its curves may end on
    const marks = own ? [...GM_ANCHORS, ...found.landmarks] : found.landmarks;
    const markName = (v: string) => (own && v in ANCHOR_NAMES ? t(ANCHOR_NAMES[v as GmAnchor]) : v);
    settings.append(heading(t(own ? 'gm.moreLandmarks' : 'gm.lists')));
    c.landmarks.forEach((l, i) =>
      settings.append(h('div', { class: 'gm-row', id: `gm-landmark-${i}` }, pick(`gm-landmark-${i}-name`, t('gm.lists'), found.landmarks, l.name, (v) => v, (name) => set({ landmarks: c.landmarks.map((x, k) => (k === i ? { ...x, name } : x)) })), rowTools(`gm-landmark-${i}`, c.landmarks, i, (next) => set({ landmarks: next })))),
    );
    settings.append(plusButton(t('gm.add'), () => set({ landmarks: [...c.landmarks, { on: true, name: found.landmarks.find((v) => !c.landmarks.some((l) => l.name === v)) ?? '' }] }), 'gm-add-landmark'));

    const curveTypes = own ? found.curves.filter((v) => v !== 'edge' && v !== PLATFORM_OUTLINE) : found.curves;
    const regionTypes = own ? [...new Set([...FLAKE_FACES, ...found.regions])] : found.regions;
    settings.append(heading(t(own ? 'gm.moreCurves' : 'gm.curves')));
    c.curves.forEach((q, i) => {
      const id = `gm-curve-${i}`;
      const change = (next: Listed) => set({ curves: c.curves.map((x, k) => (k === i ? next : x)) });
      const same = { on: q.on, curveType: q.curveType };
      const closed = checkbox(`${id}-closed`, t('gm.closedCurve'), !!q.closed, (on) =>
        change(on ? { ...same, count: Math.max(3, q.count), closed: true, start: q.start, via: q.closed ? q.via : q.end, leftRegion: q.closed ? q.leftRegion : '' } : { ...same, count: q.count, start: q.start, end: q.closed ? q.via : q.end }),
      );
      const where = (key: string, label: string, box: HTMLElement) => [h('label', { class: 'ctl-label', for: `${id}-${key}` }, label), box];
      settings.append(
        h(
          'div',
          { class: 'gm-curve', id },
          h('div', { class: 'gm-row' }, pick(`${id}-type`, t('gm.curves'), curveTypes, q.curveType, o.curveName, (curveType) => change({ ...q, curveType })), numberBox(`${id}-count`, q.count, q.closed ? 3 : 2, 500, t('gm.points'), (count) => change({ ...q, count })), rowTools(id, c.curves, i, (next) => set({ curves: next }))),
          h(
            'div',
            { class: 'gm-ends' },
            closed,
            ...where('start', t('gm.start'), pick(`${id}-start`, t('gm.start'), marks, q.start, markName, (start) => change({ ...q, start }))),
            ...(q.closed
              ? [
                  ...where('region', t('gm.leftRegion'), pick(`${id}-region`, t('gm.leftRegion'), regionTypes, q.leftRegion, o.regionName, (leftRegion) => change({ ...q, leftRegion }))),
                  ...where('via', t('gm.via'), pick(`${id}-via`, t('gm.via'), marks, q.via, markName, (via) => change({ ...q, via }))),
                ]
              : where('end', t('gm.end'), pick(`${id}-end`, t('gm.end'), marks, q.end, markName, (end) => change({ ...q, end })))),
          ),
        ),
      );
    });
    settings.append(plusButton(t('gm.add'), () => set({ curves: [...c.curves, { on: true, curveType: curveTypes.find((v) => !c.curves.some((q) => q.curveType === v)) ?? '', count: GM_LIST_PARAMETERS.CURVE_POINTS, start: found.landmarks[0] ?? '', end: found.landmarks[1] ?? '' }] }), 'gm-add-curve'));

    if (!byTemplate) return;
    settings.append(heading(t('gm.patches')));
    c.patches.forEach((p, i) => {
      const id = `gm-patch-${i}`;
      const change = (next: Partial<typeof p>) => set({ patches: c.patches.map((x, k) => (k === i ? { ...x, ...next } : x)) });
      settings.append(
        h('div', { class: 'gm-row', id }, pick(`${id}-type`, t('gm.patches'), regionTypes, p.regionType, o.regionName, (regionType) => change({ regionType })), numberBox(`${id}-count`, p.count, GM_TEMPLATE_PARAMETERS.PATCH_MIN, GM_TEMPLATE_PARAMETERS.PATCH_MAX, t('gm.points'), (count) => change({ count })), rowTools(id, c.patches, i, (next) => set({ patches: next }))),
      );
    });
    settings.append(plusButton(t('gm.add'), () => set({ patches: [...c.patches, { on: true, regionType: regionTypes.find((v) => !c.patches.some((p) => p.regionType === v)) ?? '', count: GM_TEMPLATE_PARAMETERS.PATCH_DEFAULT }] }), 'gm-add-patch'));
  };
  /** Where the template stands, and laying it: the lists as they are on this specimen, or anew by its annotations. */
  const buildTemplate = (c: GmConfig, configured: boolean, busy: boolean) => {
    clear(template);
    const own = flake();
    const info = api.gmTemplateInfo();
    if (info) template.append(h('div', { class: 'mono gm-template-name', id: 'gm-template-name' }, t('gm.template.of', { file: info.file, seed: info.seed })));
    if (info?.changed) template.append(h('span', { class: 'pill pill-warn', id: 'gm-template-changed' }, t('gm.template.changed')));
    const lay = h('button', { type: 'button', class: 'btn btn-sm', id: info?.isThis ? 'gm-template-relay' : 'gm-template-set', disabled: busy || !ticked(c.patches).length, onclick: () => void api.layGmTemplate() }, t(info?.isThis ? 'gm.template.relay' : own ? 'gm.template.set' : 'gm.template.lay'));
    template.append(h('div', { class: 'btn-row' }, lay, !own && configured && useThis), showSurface);
  };

  body.append(method.el, byFrame, parts, leftOut, total, pills, missing, automatic, useThis, show, more);
  // (so that Enter is the app's, to confirm the frame)
  letGoAfterClick(body);

  let partsOf = '', settingsOf = '';
  return (kind) => {
    if (!KINDS.includes(kind)) return;
    (show.querySelector('input') as HTMLInputElement).checked = api.display.gmPoints;
    (showSurface.querySelector('input') as HTMLInputElement).checked = api.display.gmSurface;
    if (kind === 'display') return;
    const st = api.store.state, c = st.gm;
    const { type } = st.specimen;
    const own = type === 'flake';
    const grid = !own && c.coreMethod === 'grid';
    const byTemplate = usesTemplate(c, type);
    const r = api.gmResult();
    const noFrame = grid && !st.specimen.frame;
    const configured = own || c.landmarks.length + c.curves.length + c.patches.length > 0;
    /** Nothing asked for yet: one button, that fills the lists. */
    const empty = !grid && !configured;

    // (built anew only when what they show changes: a box being typed in stays)
    const summary = gmConfigSummary(c);
    const partsKey = JSON.stringify([type, summary, r?.uncertain]);
    if (partsKey !== partsOf) {
      partsOf = partsKey;
      buildParts(c, r?.uncertain ?? []);
      clear(gridSize);
      gridSize.append(gridBoxes('gm-core', t('gm.method.grid'), c.coreGrid, FRAME_GRID_PARAMETERS.MIN, FRAME_GRID_PARAMETERS.MAX, (coreGrid) => set({ coreGrid })));
    }
    const candidates = grid ? null : api.gmCandidates();
    const settingsKey = JSON.stringify([type, summary, candidates]);
    if (settingsKey !== settingsOf) {
      settingsOf = settingsKey;
      if (candidates) buildSettings(c, candidates);
    }
    method.set(c.coreMethod);
    method.el.hidden = own;
    byFrame.hidden = !grid || noFrame;
    frame.refresh();
    parts.hidden = grid || empty;
    more.hidden = grid;
    show.hidden = total.hidden = noFrame || empty;

    // the button: alone in the first layer while there is nothing, among the details afterwards
    const busy = api.gmLayingNow() || !api.hasMesh();
    useThis.disabled = busy || !gmListable(st);
    useThis.classList.toggle('btn-primary', empty);
    if (byTemplate) buildTemplate(c, configured, busy);
    template.hidden = !byTemplate;
    if (!template.contains(useThis)) body.insertBefore(useThis, show);
    useThis.hidden = own || grid;
    automatic.hidden = !noFrame;
    automatic.disabled = !api.hasMesh();

    // what this specimen has more than one of is not listed: told where the lists were made
    const info = byTemplate && !own && !empty ? api.gmTemplateInfo() : null;
    const out = byTemplate && !own && !empty && (!info || info.isThis) ? gmLeftOut(st, c) : [];
    leftOut.hidden = !out.length;
    leftOut.textContent = out.length ? t('gm.leftOut', { list: out.map((x) => `${x.what === 'landmark' ? x.name : x.what === 'curve' ? o.curveName(x.name) : o.regionName(x.name)} ×${x.n}`).join(t('fill.listJoin')) }) : '';

    const n = r && (r.complete || r.method === 'template') ? r.rows.length : gmTotal(c, type, st.landmarks.every((l) => l.code !== 'platform_end'));
    o.count(n);
    clear(total);
    total.append(numRow(t('gm.total'), fmtCount(n), '', 'gm-total'));
    // what lacks: by name, where it goes with a thing of the specimen's
    const lacks = empty ? [] : r ? r.missing : gmMissingInputs(st);
    const named = empty ? [] : (r?.details ?? []);
    incomplete.hidden = !lacks.length || noFrame;
    clear(missing);
    missing.hidden = !lacks.length;
    for (const d of [...named, ...lacks.filter((m) => !named.some((x) => x.code === m)).map((code) => ({ code, name: '' }))]) missing.append(h('li', { 'data-code': d.code }, o.lacking(d)));
    const toCheck = r?.flagged?.length ?? 0;
    flagged.hidden = !toCheck;
    flagged.textContent = toCheck ? t('gm.flagged', { n: toCheck }) : '';
    pills.hidden = incomplete.hidden && flagged.hidden;
  };
}
