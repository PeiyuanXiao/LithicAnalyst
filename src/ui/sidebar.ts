import {
  setRetouchFitPct,
  deleteTechnologicalAxis,
  setCurveEdgeAngle,
  setPlaneRegion,
  setRegionRetouchLayer, otherRetouchSide, setRegionScar, setGmConfig,
  setRegionNote, setLandmarkNote, setWorkingEdgeNote,
  addSemilandmarkSet,
  deleteLandmark,
  deleteSemilandmarkSet,
  renameLandmark,
  reorderLandmark,
  updateSemilandmarkSet,
  addSequence,
  deleteRelation,
  deleteSequence,
  moveInSequence,
  moveSequence,
  setRelation,
  setScarSequence,
  updateSequence,
  deleteCurve,
  deleteMeasurement,
  deletePlane,
  deleteSection,
  deleteRegion,
  resetConfigFace,
  setBiconeRole,
  setConfigAxis,
  setConfigModel,
  setConfigJoin,
  setConfigPolarity,
  setConfigRole,
  setConfigSurfaceType,
  addSymmetry,
  deleteSymmetry,
  setSymmetryLabel,
  setSymmetryNote,
  setSymmetrySource,
  swapBicone,
  swapSymmetry,
  deleteScar,
  flipPlane,
  setPlaneCurve,
  setPlaneExclusion,
  setPlaneReference,
  setPlaneVisible,
  updateSection,
  setSectionLabel,
  setCurveAttribute,
  setCurveLabel,
  setScarAttribute,
  setScarLabel,
} from '../core/actions';
import { curveLength } from '../core/curveGeometry';
import { measuredLine } from '../compute/measuredLine';
import { onCoreEdge, planeChoices, referencePlane, type PlaneChoice } from '../compute/planes';
import { BACK_RIDGE, BICONE_ROLES, CONFIG_MODELS, CONFIG_ROLES, CURVE_FIELDS, customValue, fieldLock, hasEdgeAngles, hasWorkingEdges, isCustomValue, isUpperRegion, regionsInUse, measuresEdgeAngle, offeredOptions, optionKey, PLATFORM_OUTLINE, POLARITIES, REGION_FIELDS, RETOUCH_LAYERS, UPPER_REGION_TYPES, SCAR_FIELDS, SPECIMEN_TYPES, takesWorkingEdges, type BiconeRole, type ConfigFace, type ConfigModel, type ConfigRole, type FieldDef, type Polarity, type SpecimenType } from '../core/fields';
import { biconeRefOf, edgeCurves, isBicone, soleEdgeCurve, type BiconeResult } from '../compute/bicone';
import type { SymmetryReason, SymmetryValues } from '../compute/symmetry';
import { EDGE_ANGLE_METHODS, type EdgeAngleMethod, type EdgeAngleResult } from '../compute/edgeAngle';
import type { SinuosityItem } from '../compute/measureHint';
import type { EdgeSinuosity } from '../compute/sinuosity';
import { RETOUCH_ANGLE_METHODS, type RetouchAngleResult } from '../compute/retouchAngle';
import type { RetouchSummaryKey } from '../compute/retouchIndex';
import { FLAKE_ANGLE_SAMPLING, parsePct } from '../compute/sampling';
import { edgeAxis, rangeOf, type EdgeRetouchKey } from '../compute/workingEdge';
import { EPA_METHODS, FLAKE_ANGLES, meshSparseNearP, type EpaMethod, type FlakeAngleKind, type FlakeAngleReason, type FlakeMeasure } from '../compute/flake';
import { VI_WIDTHS_MM } from '../compute/bulb';
import { gmCounts, gmListTotal, gmMissingInputs, gmTotal, type GmAnchor } from '../compute/gm';
import { FLAKE_TEMPLATE_PATCHES, gmConfigSummary, GM_TEMPLATE_PARAMETERS, usesTemplate } from '../compute/gmTemplate';
import { landmarkName, platformSides, shownLandmarks } from '../compute/landmarks';
import type { ConfigurationResult, FlakingSurface } from '../compute/configuration';
import { SECTION_DIRECTIONS, SECTION_MIDDLE_PCT, SECTION_QUARTERS, type SectionDirection } from '../compute/sectionPlane';
import { fmtCount, fmtDuration, fmtNum, fmtPct, fmtQuantity, fmtSampling, fmtShare, MISSING, quantityUnit, type Quantity } from '../core/format';
import { measurementUnit, measurementValue } from '../core/measurements';
import { vectorLength } from '../core/store';
import { deleteWorkingEdge, updateWorkingEdge } from '../core/actions';
import { ORIGINAL_FIT_DEFAULT_PCT, scarsToCheck, type AttributeValue, type Curve, type DefaultFrame, type Measurement, type Plane, type Scar, type SymmetryRef, type SymmetrySource, type Vec3, type GmConfig } from '../core/types';
import { readPref, writePref } from '../io/autosave';
import { ARROW_COLORS, arrowColor, arrowColorModeOf, type ArrowColorMode } from '../render/arrowLayer';
import { CURVE_COLORS, curveColor } from '../render/curveLayer';
import { workingEdgeColor } from '../render/workingEdgeLayer';
import { MEASURE_COLORS } from '../render/measureLayer';
import { planeColor } from '../render/planeLayer';
import { FIGURE_BACKGROUNDS, FIGURE_VIEWS, type FigureBackground, type FigureSettings } from '../render/figure';
import type { FrameAxis } from '../core/frame';
import { SECTION_COLORS } from '../render/sectionLayer';
import { regionColorOf } from '../render/regionLayer';
import { relationInputs, relationProblems, stratigraphy, type RelationProblem, type Stratigraphy } from '../compute/relations';
import { sequenceColors, sequenceSwatch } from '../render/sequenceColor';
import { LANDMARK_COLORS } from '../render/landmarkLayer';
import type { ShadingMode } from '../render/meshView';
import type { AppApi, AppMode, EdgeChartMethod } from './appApi';
import { addButton, checkbox, coordRow, iconButton, numRow, optionList, plusButton, rowCells, segmented, selectRow, slider, softSet, textRow, textValueRow } from './controls';
import { clear, h, icon, ICONS, revealInList } from './dom';
import { EdgeAngleChart, type ChartSeries } from './edgeAngleChart';
import { SamplingBlock, sharedMark, SizeText } from './samplingBlock';
import { t, tl } from './i18n';
import { lightBall } from './lightBall';
import { reducedMotion } from './motion';
import { tip, tips } from './tooltip';
import { keepFocus } from './boxes';


/** The trash can, in the danger colour. */
const deleteButton = (id: string, onClick: () => void) => iconButton(ICONS.trash, t('arrows.delete'), onClick, { id, danger: true });

export type RefreshKind = 'hidden' | 'retouch' | 'station' | 'all' | 'flake' | 'edge' | 'sinuosity' | 'arrows' | 'curves' | 'measurements' | 'measure' | 'planes' | 'sections' | 'regions' | 'relations' | 'sequences' | 'landmarks' | 'configuration' | 'compare' | 'workspace' | 'symmetry' | 'figure' | 'selection' | 'specimen' | 'display' | 'mesh' | 'mode' | 'symmetryProgress' | 'figurePreview' | 'sectionDrag' | 'sampling' | 'edgeStation';

interface Section {
  el: HTMLElement;
  refresh: (kind: RefreshKind) => void;
  /** Only the progress of a computation moved (no values with it). */
  progress?: () => void;
  /** Only the figure's preview changed. */
  preview?: () => void;
  /** Only where the section being dragged lies changed. */
  dragged?: () => void;
  /** Shown only while this holds (besides the work mode). */
  visible?: () => boolean;
  /** Shown on a specimen of this type, whatever it holds: also what the empty sidebar shows of it before a model is open. */
  ofType?: (type: SpecimenType) => boolean;
}

/** A quantity as a number and its unit, for the separate columns of lists and tables. */
const quantity = (kind: Quantity, v: number | null | undefined, unit: string): [string, string] => [fmtQuantity(kind, v), quantityUnit(kind, unit)];

/** A manual measurement's value and unit. */
function measurementParts(m: Measurement, unit: string): [string, string] {
  const v = measurementValue(m);
  return m.type === 'angle' ? quantity('angle', v, unit) : [fmtQuantity('length', v), measurementUnit(m, unit)];
}

/** The value and unit cells of a list row (`.num-list`). */
const valueCells = ([value, unit]: [string, string]) => [h('span', { class: 'arrow-len num' }, value), h('span', { class: 'unit' }, unit)];

/** A point's coordinates, each with the decimals of a coordinate. */
const coords = (p: Vec3): string[] => [p[0], p[1], p[2]].map((x) => fmtQuantity('coord', x));

/** How long a card takes to open or close (the style sheet's `::details-content` transition). */
const FOLD_MS = 200;

/** While a card opens or closes its content is cut at its edge; open and still, what reaches out of it shows. */
function folding(el: HTMLDetailsElement): void {
  el.classList.add('is-folding');
  clearTimeout(Number(el.dataset.foldTimer ?? 0));
  el.dataset.foldTimer = String(window.setTimeout(() => el.classList.remove('is-folding'), FOLD_MS + 40));
}

/** Give a box of a card the keyboard's focus. In a card that has just begun to open nothing takes it before a frame or two; and it is brought into view once the card has its height. */
function focusIn(box: HTMLElement, frames = 10): void {
  box.focus();
  if (document.activeElement === box) window.setTimeout(() => document.activeElement === box && box.scrollIntoView({ block: 'nearest' }), FOLD_MS + 40);
  else if (frames) requestAnimationFrame(() => focusIn(box, frames - 1));
}

function section(id: string, title: string, badge?: HTMLElement): { el: HTMLDetailsElement; body: HTMLElement } {
  const el = h('details', { class: 'panel', id: `sec-${id}` }) as HTMLDetailsElement;
  el.open = readPref(`sec:${id}`, true);
  // only what the user opens or closes is remembered (not what follows the tools)
  el.addEventListener('toggle', () => {
    if (el.dataset.auto === String(el.open)) delete el.dataset.auto;
    else writePref(`sec:${id}`, el.open);
  });
  const summary = h('summary', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, title), badge ?? null);
  // (a press on the title opens or closes it: from before the change)
  summary.addEventListener('click', () => folding(el));
  const body = h('div', { class: 'panel-body' });
  el.append(summary, body);
  return { el, body };
}

/** A section's count; with nothing in it, its title recedes. */
function setCount(badge: HTMLElement, n: number): void {
  badge.textContent = String(n);
  badge.closest('.panel')?.classList.toggle('is-empty', n === 0);
}

const metaRow = (term: string, value: Node | string, title?: string) => [h('dt', {}, term), h('dd', { title }, value)];

/** The eye of a list's row, as a plane's: shown, or hidden for the session; a press on it does not select the row. */
function rowEye(api: AppApi, id: string, label: string): HTMLInputElement {
  const eye = h('input', { type: 'checkbox', class: 'plane-eye row-eye', 'data-eye': id, title: t('list.show'), 'aria-label': `${t('list.show')} ${label}` }) as HTMLInputElement;
  eye.checked = !api.isHidden(id);
  eye.addEventListener('click', (e) => e.stopPropagation());
  eye.addEventListener('change', () => api.setHidden(id, !eye.checked));
  return eye;
}

/** "2 hidden" beside a list's title while any of it is hidden: a press shows them all again (in a card's title, without folding the card). */
function hiddenPill(api: AppApi, id: string): { el: HTMLButtonElement; set: (ids: readonly string[]) => void } {
  let ids: string[] = [];
  const el = h('button', { type: 'button', class: 'pill pill-hidden', id, hidden: true }) as HTMLButtonElement;
  tip(el, t('list.showAll'));
  el.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    api.showAll(ids);
  });
  return {
    el,
    set: (all) => {
      ids = all.filter((x) => api.isHidden(x));
      el.hidden = !ids.length;
      el.textContent = t('list.hidden', { n: ids.length });
    },
  };
}

/** A card's "n hidden", right after its title. */
function titlePill(api: AppApi, el: HTMLElement, id: string): ReturnType<typeof hiddenPill> {
  const pill = hiddenPill(api, id);
  el.querySelector('.panel-title')!.after(pill.el);
  return pill;
}

/** The note field (of scars and curves): its label serves the notes of regions, landmarks and working edges too. */
const NOTE_FIELD = SCAR_FIELDS.find((f) => f.key === 'note')!;

/** A note box, as a curve's: one undo step while typing. */
function noteRow(id: string, value: string, onInput: (v: string) => void): { el: HTMLElement; input: HTMLInputElement | HTMLTextAreaElement } {
  const row = textRow(id, tl(NOTE_FIELD.label), value, onInput, { multiline: true });
  return { el: h('div', { class: 'field' }, row.el), input: row.input };
}

// ---------------------------------------------------------------- arrows

/** An enum value as shown: its option's label, the user's own text, or — when not filled in. */
/** A small tag in a list row, with a tooltip. */
function rowTag(label: string, why: string, cls = ''): HTMLElement {
  const el = h('span', { class: `tag tag-inline${cls ? ` ${cls}` : ''}` }, label);
  tip(el, why);
  return el;
}

/** A symmetry reference the configuration panel's bicone stands on (made by it, or chosen there). */
const fromBicone = (api: AppApi, id: string): boolean => api.store.state.specimen.type === 'core' && api.store.state.configuration.biconeRef === id;
const biconeTag = (): HTMLElement => rowTag(t('symmetry.bicone'), t('symmetry.bicone.why'), 'tag-bicone');

/** A scar without a direction: made by a region. */
const noDirectionTag = (): HTMLElement => rowTag(t('arrows.noDirection'), t('arrows.noDirection.why'), 'tag-no-direction');

function fieldText(f: FieldDef, v: AttributeValue | undefined): string {
  const opt = f.options?.find((o) => o.value === v);
  return opt ? tl(opt.label) : isCustomValue(f, v) ? v : MISSING;
}

function listSummary(attributes: Record<string, AttributeValue>, fields: FieldDef[] = SCAR_FIELDS): string {
  const parts: string[] = [];
  for (const f of fields) {
    if (f.type !== 'enum' || !f.listSummary) continue;
    if (f.allowCustom) {
      parts.push(fieldText(f, attributes[f.key]));
      continue;
    }
    const opt = f.options?.find((o) => o.value === attributes[f.key]);
    if (!opt) continue;
    if (f.listSummary === 'nonDefault' && opt.value === f.default) continue;
    parts.push(tl(opt.short ?? opt.label));
  }
  return parts.join(' · ');
}

function arrowsSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('arrows', t('sec.arrows'), badge);
  const list = h('ol', { class: 'arrow-list num-list', id: 'scar-list', role: 'listbox', 'aria-label': t('sec.arrows') });
  const inspector = h('div', { class: 'inspector', id: 'arrow-inspector' });
  body.append(list, inspector);
  const title = el.querySelector('.panel-title') as HTMLElement;
  const hiddenCount = titlePill(api, el, 'scar-list-hidden');
  list.classList.add('has-eyes');

  let builtFor: string | null = null;
  let refs: { label: HTMLInputElement; setters: Array<(a: Scar) => void>; coords: HTMLElement; length: HTMLElement } | null = null;

  /** Which sequence the scar is in (options follow the sequences). */
  const sequenceField = (): { el: HTMLElement; set: (a: Scar) => void } => {
    const select = h('select', { id: 'scar-sequence', class: 'ctl-select' }) as HTMLSelectElement;
    select.addEventListener('change', () => api.selection.id && setScarSequence(api.store, api.selection.id, select.value || null));
    return {
      el: h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'scar-sequence' }, t('arrows.sequence')), select),
      set: (a) => {
        const st = api.store.state;
        clear(select);
        select.append(h('option', { value: '' }, t('sequence.none')), ...st.sequences.map((q) => h('option', { value: q.id }, q.label)));
        select.value = st.sequences.find((q) => q.scarIds.includes(a.id))?.id ?? '';
      },
    };
  };

  const renderList = () => {
    const st = api.store.state;
    const generic = st.specimen.type === 'generic';
    title.textContent = t(generic ? 'sec.arrows.generic' : 'sec.arrows');
    setCount(badge, st.scars.length);
    hiddenCount.set(st.scars.map((s) => s.id));
    list.hidden = st.scars.length === 0;
    clear(list);
    const sel = api.selection.id;
    const unit = st.specimen.unit;
    const colorMode = arrowColorModeOf(api.display.arrows.colorMode, st.specimen.type);
    const seq = colorMode === 'sequence' ? sequenceColors(st.sequences) : null;
    const toCheck = scarsToCheck(st);
    for (const a of st.scars) {
      const isSel = a.id === sel;
      const color = isSel ? ARROW_COLORS.selected : arrowColor(a, colorMode, seq);
      const li = h(
        'li',
        {
          class: `arrow-row${api.isHidden(a.id) ? ' is-hidden' : ''}`,
          role: 'option',
          'aria-selected': String(isSel),
          'data-id': a.id,
          onclick: () => api.selection.set(a.id),
          ondblclick: () => api.focusArrow(a.id),
        },
        h('span', { class: 'chip', style: `--chip:${color}` }),
        h('span', { class: 'arrow-id mono' }, a.label, toCheck.has(a.id) ? h('span', { class: 'check-dot', role: 'img', title: t('arrows.toCheck'), 'aria-label': t('arrows.toCheck') }) : null),
        h('span', { class: 'arrow-meta' }, a.vector ? null : noDirectionTag(), generic ? '' : listSummary(a.attributes)),
        ...valueCells(a.vector ? quantity('length', vectorLength(a.vector), unit) : [MISSING, '']),
        rowEye(api, a.id, a.label),
      );
      list.append(li);
      if (isSel) requestAnimationFrame(() => revealInList(list, li));
    }
  };

  const buildField = (f: FieldDef, a: Scar): { el: HTMLElement; set: (a: Scar) => void } => {
    const id = `field-${f.key}`;
    const current = a.attributes[f.key];
    const onPick = (v: string) => {
      if (api.selection.id) setScarAttribute(api.store, api.selection.id, f.key, v);
    };
    if (f.type === 'enum' && f.options && (f.numberKeys || f.shiftNumberKeys)) {
      // number keys (or Shift + number keys) set it; a field that follows another is locked meanwhile
      const key = (i: number) => {
        const k = optionKey(i);
        return k === undefined ? undefined : `${f.shiftNumberKeys ? '⇧' : ''}${k}`;
      };
      const ctl = optionList(id, tl(f.label), f.options.map((o, i) => ({ value: o.value, label: tl(o.label), key: key(i) })), String(current), onPick);
      // a greyed option says what greys it (the same lock that does)
      let lockedBy = '';
      for (const b of ctl.el.querySelectorAll<HTMLButtonElement>('button')) tips.attach(b, () => (b.disabled && lockedBy ? { label: lockedBy } : null));
      const set = (x: Scar) => {
        ctl.set(String(x.attributes[f.key]));
        const lock = fieldLock(x.attributes, f.key);
        const by = lock ? SCAR_FIELDS.find((g) => g.key === lock.key) : undefined;
        lockedBy = lock && by ? t('field.lockedNa', { field: tl(by.label), value: fieldText(by, lock.value), what: tl(f.label) }) : '';
        ctl.enable((v) => !lock || v === 'na');
      };
      set(a);
      return { el: h('div', { class: 'field', 'data-field': f.key }, ctl.el), set };
    }
    if (f.type === 'enum' && f.options) {
      const ctl = segmented(id, tl(f.label), f.options.map((o) => ({ value: o.value, label: tl(o.label) })), String(current), onPick);
      return { el: h('div', { class: 'field' }, ctl.el), set: (x) => ctl.set(String(x.attributes[f.key])) };
    }
    const row = textRow(id, tl(f.label), current === null || current === undefined ? '' : String(current), (v) => {
      if (api.selection.id) setScarAttribute(api.store, api.selection.id, f.key, v);
    }, { multiline: true });
    return {
      el: h('div', { class: 'field' }, row.el),
      set: (x) => {
        const v = x.attributes[f.key];
        softSet(row.input, v === null || v === undefined ? '' : String(v));
      },
    };
  };

  const renderInspector = (force: boolean) => {
    const st = api.store.state;
    const id = api.selection.id;
    const a = id ? api.store.scar(id) : undefined;
    if (!a) {
      clear(inspector);
      builtFor = null;
      refs = null;
      return;
    }
    // a generic specimen's arrows have a label and no scar attributes
    const built = `${a.id}|${st.specimen.type === 'generic'}`;
    if (force || builtFor !== built || !refs) {
      clear(inspector);
      const label = h('input', {
        id: 'insp-label',
        class: 'ctl-text mono insp-label',
        type: 'text',
        'aria-label': t('arrows.label'),
        autocomplete: 'off',
        spellcheck: 'false',
      }) as HTMLInputElement;
      label.value = a.label;
      label.addEventListener('input', () => {
        if (api.selection.id) setScarLabel(api.store, api.selection.id, label.value);
      });
      const head = h(
        'div',
        { class: 'insp-head' },
        label,
        h('button', { type: 'button', class: 'icon-btn', id: 'insp-focus', title: t('arrows.focus'), 'aria-label': t('arrows.focus'), onclick: () => api.selection.id && api.focusArrow(api.selection.id) }, icon(ICONS.target)),
        deleteButton('insp-delete', () => api.selection.id && deleteScar(api.store, api.selection.id)),
      );
      // a generic specimen's arrows: the note alone
      const fields = st.specimen.type === 'generic' ? [buildField(NOTE_FIELD, a)] : [...SCAR_FIELDS.map((f) => buildField(f, a)), sequenceField()];
      const coordsEl = h('dl', { class: 'coord-grid', id: 'arrow-coords' });
      const lengthEl = h('dl', { class: 'num-grid' });
      inspector.append(head, ...fields.map((f) => f.el), coordsEl, lengthEl);
      refs = { label, setters: fields.map((f) => f.set), coords: coordsEl, length: lengthEl };
      builtFor = built;
    }
    softSet(refs.label, a.label);
    for (const set of refs.setters) set(a);
    clear(refs.coords);
    clear(refs.length);
    const u = st.specimen.unit;
    const v = a.vector;
    refs.coords.hidden = refs.length.hidden = !v;
    if (v) {
      const cu = quantityUnit('coord', u);
      refs.coords.append(...coordRow(t('arrows.start'), coords(v.start), cu), ...coordRow(t('arrows.end'), coords(v.end), cu));
      refs.length.append(numRow(t('arrows.length'), ...quantity('length', vectorLength(v), u), 'arrow-length'));
    }
  };

  const refresh = (kind: RefreshKind) => {
    if (kind === 'mesh' || kind === 'curves') return;
    renderList();
    if (kind !== 'display' && kind !== 'hidden') renderInspector(kind === 'all');
  };
  refresh('all');
  return { el, refresh };
}

// ---------------------------------------------------------------- curves

/** Why a back ridge parts no back: each end, how far the nearest boundary curve lies, how near it must come, and whether it is joined; or that both are, and no face parted. */
/**
 * How far P lies from the platform region and how far it may: "P 0.74 mm from the platform region, tolerance 1.00 mm"; without a
 * unit the tolerance says how many mean edges it is.
 */
export function popOffText(distance: number, reach: number, edges: number | null, unit: string): string {
  const u = quantityUnit('length', unit);
  const len = (v: number) => `${fmtQuantity('length', v)}${u ? ` ${u}` : ''}`;
  return edges === null ? t('flake.popOff', { d: len(distance), reach: len(reach) }) : t('flake.popOffEdges', { d: len(distance), n: String(edges), reach: len(reach) });
}

function backWhy(api: AppApi, curveId: string): { label: string; lines?: string[] } | null {
  const info = api.curveEnds(curveId);
  if (!info) return null;
  const st = api.store.state;
  if (info.ends.every((e) => e.joined)) return { label: t('curves.backBothJoined') };
  const u = quantityUnit('length', st.specimen.unit) || t('unit.coordUnits');
  const len = (v: number) => `${fmtQuantity('length', v)} ${u}`;
  const lines = info.ends.map((e, i) => {
    const to = st.curves.find((x) => x.id === e.to);
    return t(i === 0 ? 'curves.endStart' : 'curves.endEnd', {
      what: e.distance === null || !to ? t('curves.endNone') : t('curves.endFrom', { curve: fieldText(CURVE_FIELDS[0], to.attributes.type), d: len(e.distance) }),
      reach: len(info.reach),
      state: t(e.joined ? 'curves.endJoined' : 'curves.endOpen'),
    });
  });
  return { label: t('curves.noBack'), lines };
}

function curvesSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('curves', t('sec.curves'), badge);
  const list = h('ol', { class: 'arrow-list num-list', id: 'curve-list', role: 'listbox', 'aria-label': t('sec.curves') });
  const inspector = h('div', { class: 'inspector', id: 'curve-inspector' });
  body.append(list, inspector);
  const hiddenCount = titlePill(api, el, 'curve-list-hidden');
  list.classList.add('has-eyes');

  let builtFor: string | null = null;
  let refs: { label: HTMLInputElement; setters: Array<(c: Curve) => void>; meta: HTMLElement; complete: HTMLButtonElement } | null = null;

  const renderList = () => {
    const st = api.store.state;
    setCount(badge, st.curves.length);
    hiddenCount.set(st.curves.map((c) => c.id));
    list.hidden = st.curves.length === 0;
    clear(list);
    const sel = api.selection.id;
    const unit = st.specimen.unit;
    for (const c of st.curves) {
      const isSel = c.id === sel;
      const color = isSel ? CURVE_COLORS.selected : curveColor(c);
      const li = h(
        'li',
        {
          class: `arrow-row curve-row${api.isHidden(c.id) ? ' is-hidden' : ''}`,
          role: 'option',
          'aria-selected': String(isSel),
          'data-id': c.id,
          onclick: () => api.selection.set(c.id),
          ondblclick: () => api.focusCurve(c.id),
        },
        h('span', { class: 'chip chip-line', style: `--chip:${color}` }),
        h('span', { class: 'arrow-id mono' }, c.label),
        h('span', { class: 'arrow-meta' }, listSummary(c.attributes, CURVE_FIELDS)),
        ...valueCells(quantity('length', curveLength(c), unit)),
        rowEye(api, c.id, c.label),
      );
      list.append(li);
      if (isSel) requestAnimationFrame(() => revealInList(list, li));
    }
  };

  const buildField = (f: FieldDef, c: Curve): { el: HTMLElement; set: (c: Curve) => void } => {
    const id = `curve-field-${f.key}`;
    const current = c.attributes[f.key];
    const onPick = (v: string) => {
      if (api.selection.id) setCurveAttribute(api.store, api.selection.id, f.key, v);
    };
    if (f.type === 'enum' && f.options && f.allowCustom) return customField(api, f, id, String(current ?? ''), api.store.state.specimen.type, onPick);
    if (f.type === 'enum' && f.options) {
      const ctl = f.numberKeys
        ? optionList(id, tl(f.label), f.options.map((o, i) => ({ value: o.value, label: tl(o.label), key: optionKey(i) })), String(current), onPick)
        : segmented(id, tl(f.label), f.options.map((o) => ({ value: o.value, label: tl(o.label) })), String(current), onPick);
      return { el: h('div', { class: 'field' }, ctl.el), set: (x) => ctl.set(String(x.attributes[f.key])) };
    }
    const row = textRow(id, tl(f.label), current === null || current === undefined ? '' : String(current), (v) => {
      if (api.selection.id) setCurveAttribute(api.store, api.selection.id, f.key, v);
    }, { multiline: true });
    return {
      el: h('div', { class: 'field' }, row.el),
      set: (x) => {
        const v = x.attributes[f.key];
        softSet(row.input, v === null || v === undefined ? '' : String(v));
      },
    };
  };

  const renderInspector = (force: boolean) => {
    const st = api.store.state;
    const id = api.selection.id;
    const c = id ? api.store.curve(id) : undefined;
    if (!c) {
      clear(inspector);
      builtFor = null;
      refs = null;
      return;
    }
    if (force || builtFor !== c.id || !refs) {
      clear(inspector);
      const label = h('input', {
        id: 'curve-insp-label',
        class: 'ctl-text mono insp-label',
        type: 'text',
        'aria-label': t('arrows.label'),
        autocomplete: 'off',
        spellcheck: 'false',
      }) as HTMLInputElement;
      label.value = c.label;
      label.addEventListener('input', () => {
        if (api.selection.id) setCurveLabel(api.store, api.selection.id, label.value);
      });
      const head = h(
        'div',
        { class: 'insp-head' },
        label,
        h('button', { type: 'button', class: 'icon-btn', id: 'curve-insp-focus', title: t('arrows.focus'), 'aria-label': t('arrows.focus'), onclick: () => api.selection.id && api.focusCurve(api.selection.id) }, icon(ICONS.target)),
        deleteButton('curve-insp-delete', () => api.selection.id && deleteCurve(api.store, api.selection.id)),
      );
      const fields = CURVE_FIELDS.map((f) => buildField(f, c));
      const meta = h('dl', { class: 'num-grid' });
      // an open curve along part of the edge, carried on round until it closes
      const complete = h('button', { type: 'button', class: 'btn btn-sm', id: 'curve-complete', onclick: () => api.selection.id && api.completeLoop(api.selection.id) }, t('curves.complete')) as HTMLButtonElement;
      inspector.append(head, ...fields.map((f) => f.el), meta, h('div', { class: 'btn-row' }, complete));
      refs = { label, setters: fields.map((f) => f.set), meta, complete };
      builtFor = c.id;
    }
    softSet(refs.label, c.label);
    for (const set of refs.setters) set(c);
    clear(refs.meta);
    const u = st.specimen.unit;

    refs.meta.append(numRow(t('arrows.length'), ...quantity('length', curveLength(c), u), 'curve-length'), textValueRow(t('curves.closed'), t(c.closed ? 'curves.yes' : 'curves.no')));
    // the platform outline must be closed before it means anything
    if (c.attributes.type === PLATFORM_OUTLINE && !c.closed) refs.meta.append(h('dt', {}), h('dd', { class: 'text', id: 'curve-outline-open' }, h('span', { class: 'pill pill-warn' }, t('curves.notClosed'))));
    // a back ridge that parts no back from the dorsal face (its ends not on the edge or the outline)
    if (c.attributes.type === BACK_RIDGE && st.specimen.type === 'flake' && api.backCut(c.id) === false) {
      const pill = h('span', { class: 'pill pill-warn', id: 'curve-back-why' }, t('curves.noBack'));
      tips.attach(pill, () => backWhy(api, c.id));
      refs.meta.append(h('dt', {}), h('dd', { class: 'text', id: 'curve-back-uncut' }, pill));
    }
    // what runs along the platform is not measured as edge: say how much is
    const line = measuredLine(c, st);
    if (line.points !== c.points) refs.meta.append(numRow(t('curves.measuredLength'), ...quantity('length', curveLength(line), u), 'curve-measured-length'));
    // a flake's edge need not close when a platform outline ends it: it would only go along the platform
    const endsOnOutline = c.attributes.type === 'edge' && st.specimen.type === 'flake' && st.curves.some((x) => x.attributes.type === PLATFORM_OUTLINE && x.closed);
    (refs.complete.parentElement as HTMLElement).hidden = c.closed || endsOnOutline;
    refs.complete.disabled = c.anchors.length < 3 || api.completingLoop();
  };

  const refresh = (kind: RefreshKind) => {
    if (kind === 'mesh' || kind === 'arrows') return;
    renderList();
    // another type of specimen offers other curve types
    if (kind !== 'display' && kind !== 'hidden') renderInspector(kind === 'all' || kind === 'specimen');
  };
  refresh('all');
  return { el, refresh };
}

/** The stretches of the curves measured that are measured on their own: the list, a name, the other way round a closed curve. */
function workingEdgesSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('working-edges', t('sec.workingEdges'), badge);
  const list = h('ol', { class: 'arrow-list num-list', id: 'working-edge-list', role: 'listbox', 'aria-label': t('sec.workingEdges') });
  const inspector = h('div', { class: 'inspector', id: 'working-edge-inspector' });
  const generate = h('button', { type: 'button', class: 'btn btn-sm', id: 'working-edge-generate', onclick: () => api.generateWorkingEdges() }, t('edges.generate')) as HTMLButtonElement;
  const foot = h('div', { class: 'btn-row' }, generate);
  body.append(list, inspector, foot);
  const hiddenCount = titlePill(api, el, 'working-edge-list-hidden');
  list.classList.add('has-eyes');
  let builtFor: string | null = null;
  let refs: { name: HTMLInputElement; note: HTMLInputElement | HTMLTextAreaElement; other: HTMLElement; status: HTMLElement } | null = null;

  const renderList = () => {
    const st = api.store.state;
    setCount(badge, st.workingEdges.length);
    hiddenCount.set(st.workingEdges.map((e) => e.id));
    list.hidden = !st.workingEdges.length;
    clear(list);
    const sel = api.selection.id;
    const rows = api.workingEdgeDetails();
    for (const e of st.workingEdges) {
      const c = api.store.curve(e.curveId);
      const length = rows.find((d) => d.row.id === e.id)?.row.length ?? (c ? rangeOf(edgeAxis(measuredLine(c, st), st.specimen.unit), e.start, e.end).length : null);
      const li = h(
        'li',
        { class: `arrow-row${api.isHidden(e.id) ? ' is-hidden' : ''}`, role: 'option', 'aria-selected': String(e.id === sel), 'data-id': e.id, onclick: () => api.selection.set(e.id) },
        h('span', { class: 'chip chip-line', style: `--chip:${e.id === sel ? CURVE_COLORS.selected : workingEdgeColor(e.label)}` }),
        h('span', { class: 'arrow-id mono' }, e.label),
        h('span', { class: 'arrow-meta' }, [e.name, c?.label].filter(Boolean).join(' · ')),
        ...valueCells(quantity('length', length, st.specimen.unit)),
        rowEye(api, e.id, e.label),
      );
      list.append(li);
      if (e.id === sel) requestAnimationFrame(() => revealInList(list, li));
    }
    generate.disabled = !st.curves.some((c) => takesWorkingEdges(c, st.specimen.type) && !st.workingEdges.some((e) => e.curveId === c.id));
  };

  const renderInspector = () => {
    const e = api.store.workingEdge(api.selection.id ?? '');
    if (!e) {
      clear(inspector);
      builtFor = null;
      refs = null;
      return;
    }
    if (builtFor !== e.id || !refs) {
      clear(inspector);
      const id = e.id;
      const name = textRow('working-edge-name', t('edges.name'), e.name, (v) => void updateWorkingEdge(api.store, id, { name: v }));
      const note = noteRow('working-edge-note', e.note, (v) => setWorkingEdgeNote(api.store, id, v));
      const other = h('button', { type: 'button', class: 'btn btn-sm', id: 'working-edge-other', onclick: () => api.otherEdgeStretch(id) }, t('edges.other'));
      const status = h('span', { class: 'pill pill-warn', id: 'working-edge-not-measured', hidden: true }, t('edges.notMeasured'));
      inspector.append(
        h('div', { class: 'insp-head' }, h('span', { class: 'arrow-id mono', id: 'working-edge-label' }, e.label), deleteButton('working-edge-delete', () => deleteWorkingEdge(api.store, id))),
        h('div', { class: 'field' }, name.el),
        note.el,
        status,
        h('div', { class: 'btn-row' }, other),
      );
      refs = { name: name.input as HTMLInputElement, note: note.input, other: other.parentElement as HTMLElement, status };
      builtFor = e.id;
    }
    const st = api.store.state;
    const c = api.store.curve(e.curveId);
    softSet(refs.name, e.name);
    softSet(refs.note, e.note);
    refs.other.hidden = !c || !measuredLine(c, st).closed;
    refs.status.hidden = !!c && takesWorkingEdges(c, st.specimen.type);
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'curves', 'selection', 'specimen', 'edge', 'retouch', 'figure', 'hidden'].includes(kind)) return;
    renderList();
    renderInspector();
  };
  refresh('all');
  return { el, refresh, visible: () => hasWorkingEdges(api.store.state.specimen.type) && (api.store.state.workingEdges.length > 0 || api.store.state.curves.some((c) => takesWorkingEdges(c, api.store.state.specimen.type))) };
}

/** Over a chart along a curve: all of it, or one of its working edges. What to show, not what there is: never in the file. */
function edgeChoice(id: string, onChange: () => void) {
  const box = h('div', { id: `${id}-box`, hidden: true });
  let key = '';
  let chosen = 'all';
  let control: ReturnType<typeof segmented> | null = null;
  return {
    el: box,
    /** These are the curve's: what the chart is to mark and show. */
    update<E extends { label: string; from: number; to: number; color: string }>(edges: readonly E[]): { edges: readonly E[]; view: E | null } {
      const now = edges.map((e) => e.label).join();
      if (now !== key) {
        key = now;
        clear(box);
        control = edges.length
          ? segmented(id, t('edges.view'), [{ value: 'all', label: t('edge.series.all') }, ...edges.map((e) => ({ value: e.label, label: e.label }))], chosen, (v) => {
              chosen = v;
              onChange();
            })
          : null;
        if (control) box.append(control.el);
      }
      if (!edges.some((e) => e.label === chosen)) chosen = 'all';
      control?.set(chosen);
      box.hidden = !control;
      return { edges, view: edges.find((e) => e.label === chosen) ?? null };
    },
  };
}

/** The value that stands for the user's own text in the option list. */
const CUSTOM = 'custom';

/**
 * An enum field that also takes the user's own text: its offered options with
 * number keys, then Custom (the next key), which opens a text box suggesting the
 * custom values used so far (Enter keeps the text, Esc lets it go). An older
 * code no longer offered is shown while the item has it.
 */
function customField(api: AppApi, f: FieldDef, id: string, current: string, specimenType: SpecimenType, onPick: (v: string) => void): { el: HTMLElement; set: (x: { attributes: Record<string, AttributeValue> }) => void } {
  const offered = offeredOptions(f, specimenType);
  // a code not offered on this type of specimen is shown while the item has it
  const legacy = f.options?.find((o) => o.value === current && !offered.includes(o));
  const shown = (v: string) => (isCustomValue(f, v) ? CUSTOM : v);
  const ctl = optionList(
    id,
    tl(f.label),
    [
      ...offered.map((o, i) => ({ value: o.value, label: tl(o.label), key: optionKey(i) })),
      ...(legacy ? [{ value: legacy.value, label: tl(legacy.label) }] : []),
      // always the last choice (the tenth takes 0)
      { value: CUSTOM, label: t('field.custom'), key: optionKey(offered.length) },
    ],
    shown(current),
    (v) => {
      if (v === CUSTOM) return open();
      input.hidden = true;
      onPick(v);
    },
  );
  // a region's upper types (parts the boundary curves cut out) set apart by a thin line before and after; order and keys unchanged
  const upper = [...ctl.el.querySelectorAll<HTMLElement>('.opt-btn')].filter((b) => REGION_FIELDS.includes(f) && isUpperRegion(b.dataset.value ?? '', specimenType));
  if (upper.length) {
    const line = () => h('div', { class: 'opt-sep', role: 'separator' });
    if (upper[0].previousElementSibling) upper[0].before(line());
    if (upper[upper.length - 1].nextElementSibling) upper[upper.length - 1].after(line());
  }
  const customLabel = ctl.el.querySelector(`#${id}-${CUSTOM} span`) as HTMLElement;
  const list = h('datalist', { id: `${id}-suggest` });
  const input = h('input', { class: 'ctl-text', id: `${id}-text`, type: 'text', list: `${id}-suggest`, autocomplete: 'off', spellcheck: 'false', 'aria-label': t('field.custom'), hidden: true }) as HTMLInputElement;
  let value = current;
  const show = (v: string) => {
    value = v;
    ctl.set(shown(v));
    customLabel.textContent = isCustomValue(f, v) ? `${t('field.custom')} · ${v}` : t('field.custom');
  };
  function open() {
    clear(list);
    for (const s of api.customValues(f)) list.append(h('option', { value: s }));
    input.value = isCustomValue(f, value) ? value : '';
    input.hidden = false;
    input.focus();
    input.select();
  }
  const cancel = () => {
    input.hidden = true;
    show(value);
  };
  input.addEventListener('keydown', (e) => {
    // typed text is no shortcut
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      input.hidden = true;
      onPick(customValue(f, input.value, specimenType));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  input.addEventListener('blur', () => !input.hidden && cancel());
  show(current);
  return { el: h('div', { class: 'field' }, ctl.el, input, list), set: (x) => show(String(x.attributes[f.key] ?? '')) };
}

// ---------------------------------------------------------------- display

/** Display settings: shown in a panel over the view, not in the sidebar. */
function displaySection(api: AppApi): Section {
  const body = h('div', { class: 'display-body', id: 'display-body' });
  const el = body;
  const d = api.display;
  const shading = segmented('shading', t('display.shading'), [
    { value: 'plain', label: t('shading.plain') },
    { value: 'scan', label: t('shading.scan'), disabled: !!api.shadingWhyNot('scan') },
    { value: 'curvature', label: t('shading.curvature') },
    { value: 'height', label: t('shading.height'), disabled: !!api.shadingWhyNot('height') },
    { value: 'symmetry', label: t('shading.symmetry'), disabled: !!api.shadingWhyNot('symmetry') },
  ], d.shading, (v) => api.setDisplay((x) => (x.shading = v as ShadingMode), 'shading'));
  // a greyed one says what it needs
  for (const b of shading.el.querySelectorAll<HTMLButtonElement>('button')) {
    tips.attach(b, () => {
      const why = b.disabled ? api.shadingWhyNot(b.dataset.value as ShadingMode) : null;
      return why ? { label: why } : null;
    });
  }
  // by mirror deviation: which reference, and up to what the colours go
  const symRef = h('select', { id: 'symmetry-shading-ref', class: 'ctl-select' }) as HTMLSelectElement;
  symRef.addEventListener('change', () => api.setDisplay((x) => (x.symmetryRef = symRef.value), 'symmetry'));
  const symRefRow = h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'symmetry-shading-ref' }, t('display.symmetryRef')), symRef);
  const symLimit = slider({
    id: 'symmetry-limit', label: t('display.symmetryLimit'), min: 0, max: 1, step: 0.01, value: 1,
    format: (v) => {
      const u = api.symmetryLimit()?.unit ?? '';
      return `${fmtQuantity('length', v)}${u ? ` ${u}` : ''}`;
    },
    onInput: (v) => api.setSymmetryLimit(v),
  });
  const symGroup = h('div', { class: 'subgroup', id: 'symmetry-shading-group' }, symRefRow, symLimit.el);
  // by height over a plane: which, and how far either way the colours go
  const heightLegend = h('p', { class: 'field-hint legend' }, h('span', { class: 'legend-ramp', 'aria-hidden': 'true' }), t('display.heightLegend'));
  const heightRef = h('select', { id: 'height-ref', class: 'ctl-select' }) as HTMLSelectElement;
  heightRef.addEventListener('change', () => api.setDisplay((x) => (x.heightRef = heightRef.value), 'height'));
  const heightRefRow = h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'height-ref' }, t('display.heightRef')), heightRef);
  const range0 = api.heightRange();
  const heightRange = slider({
    id: 'height-range', label: t('display.heightRange'), min: range0.min, max: range0.max, step: range0.step, value: range0.value,
    format: (v) => {
      const u = api.heightRange().unit;
      return `± ${fmtNum(v, u === 'mm' ? 2 : 3)}${u ? ` ${u}` : ''}`;
    },
    onInput: (v) => api.setHeightRange(v),
  });
  const heightGroup = h('div', { class: 'subgroup', id: 'height-group' }, heightLegend, heightRefRow, heightRange.el);
  const curvBusy = h('span', { class: 'busy-inline', hidden: true }, t('display.curvComputing'));
  const curvLegend = h('p', { class: 'field-hint legend' }, h('span', { class: 'legend-ramp', 'aria-hidden': 'true' }), t('display.curvLegend'), curvBusy);
  const curvScale = slider({
    id: 'curv-scale', label: t('display.curvScale'), min: 0, max: 100, step: 1, value: d.curvScale,
    format: (v) => String(v), onInput: (v) => api.setDisplay((x) => (x.curvScale = v), 'curvature'),
  });
  const curvContrast = slider({
    id: 'curv-contrast', label: t('display.curvContrast'), min: 0.3, max: 3, step: 0.1, value: d.curvContrast,
    format: (v) => `×${v.toFixed(1)}`, onInput: (v) => api.setDisplay((x) => (x.curvContrast = v), 'curvature'),
  });
  const curvGroup = h('div', { class: 'subgroup' }, curvLegend, curvScale.el, curvContrast.el);

  const ball = lightBall(d.light.azimuthDeg, d.light.elevationDeg, (azimuthDeg, elevationDeg) => api.setDisplay((x) => Object.assign(x.light, { azimuthDeg, elevationDeg }), 'light'));
  const lightRow = h('div', { class: 'ctl' }, h('span', { class: 'ctl-label' }, t('display.light')), ball.el);

  const colorMode = selectRow('arrow-color', t('display.arrowColor'), [
    { value: 'uniform', label: t('color.uniform') },
    { value: 'completeness', label: t('color.completeness') },
    { value: 'certainty', label: t('color.certainty') },
    { value: 'direction', label: t('color.direction') },
    { value: 'sequence', label: t('color.sequence') },
  ], d.arrows.colorMode, (v) => api.setDisplay((x) => (x.arrows.colorMode = v as ArrowColorMode), 'arrows'));
  const labels = checkbox('arrow-labels', t('display.labels'), d.arrows.labels, (v) => api.setDisplay((x) => (x.arrows.labels = v), 'arrows'));
  const hidden = checkbox('arrow-hidden', t('display.hidden'), d.arrows.showHidden, (v) => api.setDisplay((x) => (x.arrows.showHidden = v), 'arrows'));
  const regions = checkbox('display-regions', t('display.regions'), d.regions, (v) => api.setDisplay((x) => (x.regions = v), 'regions'));
  /** A panel over the view, switched on or off: a row like the others, its label on the left. */
  const panelRow = (id: string, label: string, checked: boolean, onChange: (v: boolean) => void) => {
    const input = h('input', { type: 'checkbox', id, checked }) as HTMLInputElement;
    input.addEventListener('change', () => onChange(input.checked));
    return { el: h('label', { class: 'ctl', for: id }, h('span', { class: 'ctl-label' }, label), h('span', { class: 'ctl-check' }, input)), input };
  };
  const axes = panelRow('axes-show', t('display.axes'), d.axes, (v) => api.setDisplay((x) => (x.axes = v), 'axes'));
  const config = panelRow('config-show', t('sec.configuration'), d.configuration, (v) => api.setDisplay((x) => (x.configuration = v), 'configuration'));
  const harris = panelRow('harris-show', t('harris.title'), d.harris, (v) => api.setDisplay((x) => (x.harris = v), 'harris'));
  const profile = panelRow('profile-show', t('profile.title'), d.profile, (v) => api.setDisplay((x) => (x.profile = v), 'profile'));
  const coverage = panelRow('coverage-show', t('display.coverage'), d.coverage, (v) => api.setDisplay((x) => (x.coverage = v), 'coverage'));
  const gmPoints = panelRow('gm-show', t('display.gmPoints'), d.gmPoints, (v) => api.setDisplay((x) => (x.gmPoints = v), 'gm'));
  const retouchRows = [
    panelRow('retouch-section-show', t('retouch.section'), d.retouchSection, (v) => api.setDisplay((x) => (x.retouchSection = v), 'retouch')),
    panelRow('retouch-plan-show', t('retouch.plan'), d.retouchPlan, (v) => api.setDisplay((x) => (x.retouchPlan = v), 'retouch')),
    panelRow('retouch-lines-show', t('retouch.lines'), d.retouchLines, (v) => api.setDisplay((x) => (x.retouchLines = v), 'retouch')),
    panelRow('retouch-edge-show', t('retouch.edge'), d.retouchEdge, (v) => api.setDisplay((x) => (x.retouchEdge = v), 'retouch')),
  ];

  body.append(shading.el, curvGroup, heightGroup, symGroup, lightRow, colorMode.el, axes.el, config.el, harris.el, profile.el, coverage.el, gmPoints.el, ...retouchRows.map((r) => r.el), h('div', { class: 'check-row' }, labels, hidden, regions));

  const refresh = (kind: RefreshKind) => {
    // these panels belong to the annotate mode
    const type = api.store.state.specimen.type;
    const flake = type === 'flake';
    config.el.hidden = api.mode !== 'annotate' || type !== 'core';
    harris.el.hidden = api.mode !== 'annotate' || type === 'generic';
    // what a generic specimen's arrows do not have is not offered, nor what was chosen on another type shown
    for (const o of colorMode.el.querySelectorAll('option')) o.hidden = o.disabled = arrowColorModeOf(o.value as ArrowColorMode, type) !== o.value;
    colorMode.set(arrowColorModeOf(api.display.arrows.colorMode, type));
    axes.input.checked = api.display.axes;
    config.input.checked = api.display.configuration;
    harris.input.checked = api.display.harris;
    // a flake's profiles (they need the technological axis), and in the measure mode the sections of the edge angles
    const edges = api.mode === 'measure' && hasEdgeAngles(type);
    profile.el.hidden = api.mode === 'retouch' || api.mode === 'present' || !(flake || edges);
    profile.input.checked = api.display.profile;
    profile.input.disabled = !api.profileReady();
    coverage.el.hidden = !edges;
    coverage.input.checked = api.display.coverage;
    gmPoints.el.hidden = !flake || api.mode === 'retouch';
    gmPoints.input.checked = api.display.gmPoints;
    // the retouch mode's own
    for (const r of retouchRows) r.el.hidden = api.mode !== 'retouch';
    // as they are: without retouch regions they do not open by themselves
    retouchRows[0].input.checked = api.retouchPanelShown('section');
    retouchRows[1].input.checked = api.retouchPanelShown('plan');
    retouchRows[2].input.checked = api.display.retouchLines;
    retouchRows[3].input.checked = api.display.retouchEdge;
    if (kind !== 'all' && kind !== 'display' && kind !== 'mesh') return;
    shading.set(api.display.shading);
    const scanBtn = shading.el.querySelector('[data-value="scan"]') as HTMLButtonElement | null;
    if (scanBtn) scanBtn.disabled = !!api.shadingWhyNot('scan');
    curvGroup.hidden = api.display.shading !== 'curvature';
    curvBusy.hidden = !api.curvatureBusy();
    // the planes there are to go by; none: no shading by height
    const refs = api.heightReferences();
    const heightBtn = shading.el.querySelector('[data-value="height"]') as HTMLButtonElement | null;
    if (heightBtn) heightBtn.disabled = !!api.shadingWhyNot('height');
    heightGroup.hidden = api.display.shading !== 'height' || !refs.length;
    const shown = refs.map((r) => `${r.value}:${r.label}`).join();
    if (heightRef.dataset.refs !== shown) {
      heightRef.dataset.refs = shown;
      clear(heightRef);
      heightRef.append(...refs.map((r) => h('option', { value: r.value }, r.label)));
    }
    heightRef.value = api.heightReference() ?? '';
    // the references there are to go by; none: no shading by deviation
    const syms = api.symmetryReferences();
    const symBtn = shading.el.querySelector('[data-value="symmetry"]') as HTMLButtonElement | null;
    if (symBtn) symBtn.disabled = !!api.shadingWhyNot('symmetry');
    symGroup.hidden = api.display.shading !== 'symmetry' || !syms.length;
    const symShown = syms.map((r) => `${r.value}:${r.label}`).join();
    if (symRef.dataset.refs !== symShown) {
      symRef.dataset.refs = symShown;
      clear(symRef);
      symRef.append(...syms.map((r) => h('option', { value: r.value }, r.label)));
    }
    symRef.value = api.symmetryShadingRef() ?? '';
    const lim = api.symmetryLimit();
    if (lim) {
      const input = symLimit.el.querySelector('input') as HTMLInputElement;
      Object.assign(input, { min: String(lim.min), max: String(lim.max), step: String(lim.step) });
      if (document.activeElement !== input) symLimit.set(lim.value);
    }
    const range = api.heightRange();
    const input = heightRange.el.querySelector('input') as HTMLInputElement;
    Object.assign(input, { min: String(range.min), max: String(range.max), step: String(range.step) });
    if (document.activeElement !== input) heightRange.set(range.value);
    ball.set(api.display.light.azimuthDeg, api.display.light.elevationDeg);
  };
  refresh('all');
  return { el, refresh };
}

// ---------------------------------------------------------------- measure mode

/** A row of a measure with a value: it can show on the model how it was taken (`key`: `group:item`; null: it cannot). */
function hintRow<T extends HTMLElement>(row: T, key: string | null): T {
  if (key === null) return row;
  row.dataset.hint = key;
  row.tabIndex = 0;
  return row;
}

/** The rows in a box of such rows: the pointer, the keyboard's focus, a click; made anew as often as they like. */
function watchHints(api: AppApi, box: HTMLElement): void {
  const keyOf = (e: Event) => (e.target as Element | null)?.closest?.('[data-hint]')?.getAttribute('data-hint') ?? null;
  box.addEventListener('pointerover', (e) => {
    // (the gap between two rows is no row left)
    if (e.target !== box) api.hoverHint(keyOf(e));
  });
  box.addEventListener('pointerleave', () => api.hoverHint(null));
  box.addEventListener('focusin', (e) => {
    // a click also gives the focus; it only counts from the keyboard
    if ((e.target as Element).matches(':focus-visible')) api.focusHint(keyOf(e));
  });
  box.addEventListener('focusout', () => api.focusHint(null));
  box.addEventListener('click', (e) => {
    const key = keyOf(e);
    if (key) api.pinHint(key);
  });
  box.addEventListener('keydown', (e) => {
    // (a box in a row is no part of it: Space on it turns the view, as anywhere)
    if ((e.key !== 'Enter' && e.key !== ' ') || !keyOf(e) || (e.target as Element).matches('input')) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).click();
  });
}

/** Fill a box of such rows anew (or only these parts of it): the keyboard's focus stays on its row, and the rows are marked. */
function rebuildHints(api: AppApi, box: HTMLElement, fill: () => void, parts: readonly HTMLElement[] = [box]): void {
  const focused = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.hint : undefined;
  parts.forEach(clear);
  fill();
  if (focused) box.querySelector<HTMLElement>(`[data-hint="${CSS.escape(focused)}"][tabindex]`)?.focus();
  api.paintHintRows();
}

/**
 * A row of measures' list (one box: its name, value and unit; receding when the value is missing); the drawing of how it was
 * taken only with a value. `unit` false: the group's title says it.
 */
function measureRow(term: string, kind: Quantity, v: number | null, unit: string | false, id: string, hint: string, reason?: string): HTMLElement {
  const [value, u] = quantity(kind, v, unit === false ? '' : unit);
  const row = numRow(term, value, unit === false ? '' : u, id);
  if (v === null) row.classList.add('is-missing');
  // nothing to draw for an empty value: it says why, as ever
  if (reason) tip(rowCells(row).value, reason);
  return hintRow(row, v === null ? null : hint);
}

/** A group of measures under its small title. */
const measureGroup = (title: string, ...parts: HTMLElement[]): HTMLElement => h('section', { class: 'measure-group' }, h('h3', { class: 'measure-group-title' }, title), ...parts);

/** A group with nothing in it, all for the one reason: its title, "—" and why, on one line. */
const emptyGroup = (title: string, why: string, id?: string): HTMLElement =>
  h(
    'section',
    { class: 'measure-group is-empty', id },
    h('div', { class: 'measure-group-empty' }, h('h3', { class: 'measure-group-title' }, title), h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, why)),
  );

/** The same without a title: "—" and why. */
const emptyLine = (why: string, id?: string): HTMLElement => h('div', { class: 'measure-group-empty', id }, h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, why));

/** The one reason all these values are empty for, or null (one has a value, or they are empty for different reasons, or for none said). */
function oneReason(values: ReadonlyArray<number | null>, reasons: ReadonlyArray<string | undefined>): string | null {
  if (!values.length || values.some((v) => v !== null)) return null;
  const first = reasons[0];
  return first && reasons.every((r) => r === first) ? first : null;
}

const measureList = (...rows: HTMLElement[]): HTMLElement => h('dl', { class: 'num-grid' }, ...rows);

interface MeasureCell {
  /** The id of its value (`flake-<measure>`), the key of how it was taken (`group:item`), its value, its name and why it is empty. */
  id: string;
  hint: string;
  value: number | null;
  label: string;
  reason?: string;
  /** How it is written, when not as the row or the table says (a ratio in a row of volumes). */
  kind?: Quantity;
  /** What is written instead. */
  text?: string;
  /** Empty in so many columns together: the reason stands there with the dash. */
  span?: number;
}

/**
 * Measures that differ two ways, as a small table: a row for each, a column for each way; in its corner what it measures and
 * its unit (no cell repeats it). Each cell is a measure of its own: the pointer on it or the focus shows how it was taken, a
 * click fixes that; its row's name and its column's head are lit with it. A cell null: no measure there (left blank).
 */
function measureTable(id: string, corner: string, kind: Quantity, columns: string[], rows: Array<{ head: string | HTMLElement[]; kind?: Quantity; cells: Array<MeasureCell | null> }>): HTMLTableElement {
  const cell = (c: MeasureCell | null, rowKind: Quantity | undefined) => {
    if (!c) return h('td', { class: 'is-blank' });
    if (c.span) return h('td', { class: 'measure-why', id: c.id, colspan: c.span }, emptyLine(c.reason ?? ''));
    const td = h('td', { class: `num${c.value === null ? ' is-missing' : ''}`, id: c.id, 'aria-label': c.label }, c.text ?? fmtQuantity(c.kind ?? rowKind ?? kind, c.value));
    if (c.value !== null) {
      td.dataset.hint = c.hint;
      td.tabIndex = 0;
    }
    if (c.reason) tip(td, c.reason);
    return td;
  };
  return h(
    'table',
    { class: 'measure-table', id },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'measure-corner' }, corner), ...columns.map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, h('th', { scope: 'row', class: 'measure-row-head' }, ...[r.head].flat()), ...r.cells.map((c) => cell(c, r.kind))))),
  );
}

/** Such a table whose columns are sampling distances (%): the one shown is marked, a click in a column shows its distance. */
function pickable(table: HTMLTableElement, pcts: readonly number[], shown: number | null, pick: (pct: number) => void): HTMLTableElement {
  for (const row of table.querySelectorAll('tbody tr')) {
    row.querySelectorAll('td').forEach((td, i) => {
      td.classList.toggle('is-chosen', pcts[i] === shown);
      td.setAttribute('aria-pressed', String(pcts[i] === shown));
      td.addEventListener('click', () => pick(pcts[i]));
    });
  }
  return table;
}

/** A table's corner: what it measures and its unit, "VI (mm)"; the unit alone without a name. */
const cornerOf = (name: string, unit: string): string => (name && unit ? `${name} (${unit})` : name || unit);

/**
 * The values a list of measures shows, by the id of their cells: when the user's own change alters one, its row (or cell)
 * flashes pale amber. Opening a model, another specimen, undo and redo change them without it.
 */
function valueFlash(api: AppApi, box: HTMLElement): () => void {
  let last = new Map<string, string>();
  return () => {
    const now = new Map<string, string>();
    for (const c of box.querySelectorAll<HTMLElement>('dd.num[id], dd.text[id], td.num[id]')) now.set(c.id, c.textContent ?? '');
    // (a list out of sight does not flash: shown later, it would flash for what is long done)
    if (last.size && api.userChanged() && box.getClientRects().length > 0)
      for (const [id, v] of now) {
        if (!last.has(id) || last.get(id) === v) continue;
        const c = box.querySelector<HTMLElement>(`#${CSS.escape(id)}`)!;
        // the whole row, in one piece; or the table's cell
        const x = c.tagName === 'TD' ? c : (c.closest<HTMLElement>('.num-row') ?? c);
        x.classList.add('is-flash');
        x.addEventListener('animationend', () => x.classList.remove('is-flash'), { once: true });
      }
    last = now;
  };
}

function measureAutoSection(api: AppApi): Section {
  const { el, body } = section('measure-auto', t('sec.measureAuto'));
  const box = h('div', { class: 'measure-groups measure-auto', id: 'measure-auto' });
  body.append(box);
  watchHints(api, box);
  const flash = valueFlash(api, box);
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'measure', 'specimen'].includes(kind)) return;
    rebuildHints(api, box, () => {
      const m = api.autoMeasurements();
      if (!m) {
        if (api.measuringBusy()) box.append(h('p', { class: 'hint' }, t('measure.busy')));
        return;
      }
      const u = api.store.state.specimen.unit;
      const row = (id: string, term: string, kind: Quantity, v: number | null) => measureRow(term, kind, v, u, `auto-${id}`, `auto:${id}`);
      // the largest dimension, the width across it, the thickness across both: whatever the orientation
      box.append(
        measureGroup(t('measure.group.size'), measureList(row('length', t('measure.length'), 'length', m.length), row('width', t('measure.width'), 'length', m.width), row('thickness', t('measure.thickness'), 'length', m.thickness))),
        measureGroup(
          t('measure.group.whole'),
          measureList(row('area', t('measure.area'), 'area', m.surfaceArea), m.volume === null ? textValueRow(t('measure.volume'), t('measure.notClosed'), 'auto-volume') : row('volume', t('measure.volume'), 'volume', m.volume)),
        ),
      );
    });
    flash();
  };
  refresh('all');
  // a flake's are in its own section
  const ofType = (type: SpecimenType) => type !== 'flake';
  return { el, refresh, visible: () => ofType(api.store.state.specimen.type), ofType };
}

/** The kind of quantity of each of a flake's measurements. */
const flakeQuantity = (k: string): Quantity => (k === 'platform_area' ? 'area' : k === 'ipa' || k === 'psia' || k === 'bsa' || k.endsWith('_deg') ? 'angle' : 'length');

/** A flake's groups of measures, each with what is in it (a group all empty for one reason is one line). */
const FLAKE_GROUPS = {
  size: ['tech_length', 'tech_width', 'tech_thickness', 'morph_length', 'morph_width', 'morph_thickness', 'morph_tech_angle_deg'],
  platform: ['platform_width_chord', 'platform_width_path', 'platform_depth_chord', 'platform_depth_path', 'platform_area'],
  angles: ['ipa', 'psia'],
  bulb: ['bsa', 'vi_0_5mm', 'vi_1_0mm', 'vi_1_5mm'],
} as const satisfies Record<string, readonly FlakeMeasure[]>;

/**
 * A flake's measurements (measure mode), in four groups: the dimensions (technological and morphological as a small table, then
 * the angle between their axes, the area and the volume); the platform (width and depth, chord and along the surface; its area);
 * the proximal angles (EPA, at the distances of the edge angles, and the bulb angle, at its own, by the one method chosen; IPA, PSIA); the
 * bulb (BSA at its level, VI). The mesh's resolution round P is no measure of the flake: only when it is coarse, a warning by the card's
 * title says so.
 */
function flakeSection(api: AppApi): Section {
  const meshPill = h('span', { class: 'pill pill-warn', id: 'flake-mesh-sparse', hidden: true }, t('flake.meshSparse'));
  const { el, body } = section('flake', t('sec.measureAuto'), meshPill);
  tips.attach(meshPill, () => {
    const v = api.flakeMeasures()?.pop_mesh_edge ?? null;
    const u = quantityUnit('length', api.store.state.specimen.unit);
    return v === null ? null : { label: `${t('flake.pop_mesh_edge')}: ${fmtQuantity('length', v)}${u ? ` ${u}` : ''}` };
  });
  // the proximal angles' group stays as the rest is drawn anew: the bulb angle's distances are typed in it
  const before = h('div', { class: 'measure-part' }), after = h('div', { class: 'measure-part' });
  const anglesHead = h('div', { class: 'measure-part' }), epaBox = h('div', { class: 'measure-part' }), bulbBox = h('div', { class: 'measure-part' }), anglesRest = h('div', { class: 'measure-part' });
  const bulbSampling = new SamplingBlock(api, 'bulb');
  // S once, beside the group's title
  const size = new SizeText(api, 'flake-angles-size');
  const anglesGroup = h('section', { class: 'measure-group', id: 'flake-group-angles' }, anglesHead, epaBox, bulbSampling.el, bulbBox, anglesRest);
  const box = h('div', { class: 'measure-groups measure-auto', id: 'flake-measures' }, before, anglesGroup, after);
  body.append(box);
  watchHints(api, box);
  const flash = valueFlash(api, box);
  // the EPA and the bulb angle by one method at a time (both are exported); IPA and PSIA are not touched by it
  const epaMethod = segmented('epa-method', null, EPA_METHODS.map((m) => ({ value: m, label: t(`edge.method.${m}`) })), api.epaMethod, (v) => api.setEpaMethod(v as EpaMethod));
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'measure', 'specimen', 'flake', 'sampling'].includes(kind)) return;
    size.refresh();
    bulbSampling.refresh();
    const onMethod = epaMethod.el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    epaMethod.set(api.epaMethod);
    const u = api.store.state.specimen.unit;
    const m = api.flakeMeasures();
    const sparse = meshSparseNearP(m?.pop_mesh_edge ?? null, u, api.meshWarnMm());
    meshPill.hidden = !sparse;
    rebuildHints(api, box, () => {
      const empty = api.flakeEmptyReasons();
      const value = (k: FlakeMeasure) => m?.[k] ?? null;
      const off = api.flakePopOff();
      // P off the platform: how far and how far it may be
      const said = (why: FlakeAngleReason | undefined) => (why === 'pop_off_platform' && off ? popOffText(off.distance, off.reach, off.edges, u) : why ? t(`flake.empty.${why}`) : undefined);
      const reason = (k: FlakeMeasure) => said(empty?.[k]);
      const row = (k: FlakeMeasure, label = t(`flake.${k}`), unit: string | false = u) => measureRow(label, flakeQuantity(k), value(k), unit, `flake-${k}`, `flake:${k}`, reason(k));
      const cell = (k: FlakeMeasure): MeasureCell => ({ id: `flake-${k}`, hint: `flake:${k}`, value: value(k), label: t(`flake.${k}`), reason: reason(k) });
      const a = api.autoMeasurements();
      const mm = quantityUnit('length', u);
      /** A group, or one line when all of it is empty for the one reason (`others`: it has values of its own besides). */
      const group = (key: Exclude<keyof typeof FLAKE_GROUPS, 'angles'>, title: string, parts: () => HTMLElement[], others = false): HTMLElement => {
        const keys: readonly FlakeMeasure[] = FLAKE_GROUPS[key];
        const why = others ? null : oneReason(keys.map(value), keys.map(reason));
        const g = why ? emptyGroup(title, why) : measureGroup(title, ...parts());
        g.id = `flake-group-${key}`;
        return g;
      };
      const level = fmtNum(api.store.state.sampling.bsa_level_mm, 2);
      before.append(
        group(
          'size',
          t('measure.group.size'),
          () => [
            measureTable('flake-size-table', mm, 'length', [t('flake.table.tech'), t('flake.table.morph')], [
              { head: t('measure.length'), cells: [cell('tech_length'), cell('morph_length')] },
              { head: t('measure.width'), cells: [cell('tech_width'), cell('morph_width')] },
              { head: t('measure.thickness'), cells: [cell('tech_thickness'), cell('morph_thickness')] },
            ]),
            measureList(
              row('morph_tech_angle_deg'),
              measureRow(t('measure.area'), 'area', a?.surfaceArea ?? null, u, 'flake-area', 'flake:area'),
              a && a.volume === null ? textValueRow(t('measure.volume'), t('measure.notClosed'), 'flake-volume') : measureRow(t('measure.volume'), 'volume', a?.volume ?? null, u, 'flake-volume', 'flake:volume'),
            ),
          ],
          !!a,
        ),
        group('platform', t('measure.group.platform'), () => [
          measureTable('flake-platform-table', mm, 'length', [t('flake.table.chord'), t('flake.table.path')], [
            { head: t('flake.table.width'), cells: [cell('platform_width_chord'), cell('platform_width_path')] },
            { head: t('flake.table.depth'), cells: [cell('platform_depth_chord'), cell('platform_depth_path')] },
          ]),
          measureList(row('platform_area', t('flake.table.area'))),
        ]),
      );
      after.append(
        group('bulb', t('measure.group.bulb'), () => [
          measureList(row('bsa', t('flake.bsaAt', { level }))),
          measureTable('flake-vi-table', cornerOf('VI', mm), 'length', VI_WIDTHS_MM.map((w) => `${fmtNum(w, 1)} mm`), [{ head: '', cells: [cell('vi_0_5mm'), cell('vi_1_0mm'), cell('vi_1_5mm')] }]),
        ]),
      );
      // the unit in the group's title: none in a table's corner, none on the rows
      const angles = api.flakeAngles();
      const at = (kind: FlakeAngleKind, method: EpaMethod): MeasureCell[] => {
        const set = angles?.[kind];
        const name = `${kind === 'epa' ? 'EPA' : t('flake.table.bulb')} ${t(`edge.method.${method}`)}`;
        return (set?.pcts ?? []).map((pct, i) => ({ id: `flake-${kind}-${method}-${pct}`, hint: `${kind}:${method}|${pct}`, value: set![method][i], label: `${name} ${fmtPct(pct)}`, reason: set![method][i] === null ? said(set!.reasons[i][method]) : undefined }));
      };
      const cells = FLAKE_ANGLES.flatMap((k) => EPA_METHODS.flatMap((m) => at(k, m)));
      const why = oneReason([value('ipa'), value('psia'), ...cells.map((c) => c.value)], [reason('ipa'), reason('psia'), ...cells.map((c) => c.reason)]);
      const title = t('measure.group.angles');
      anglesGroup.classList.toggle('is-empty', !!why);
      anglesHead.append(h('div', { class: 'measure-angles-head' }, ...(why ? emptyGroup(title, why) : measureGroup(title)).children, size.el));
      if (why) return;
      /** An angle's table: the method chosen, a distance a column; a click on one shows it. */
      const table = (kind: FlakeAngleKind, name: string) => {
        const pcts = angles?.[kind].pcts ?? [], from = FLAKE_ANGLE_SAMPLING[kind];
        return pickable(measureTable(`flake-${kind}-table`, name, 'angle', pcts.map(fmtPct), [{ head: t(`edge.method.${api.epaMethod}`), cells: at(kind, api.epaMethod) }]), pcts, api.samplingPick(from), (v) => api.pickSampling(from, v, 'section'));
      };
      if (cells.length) anglesHead.append(epaMethod.el);
      // (its distances are the edge angles': none yet, a press goes to their box)
      if (!api.store.state.sampling.edge.values.length)
        epaBox.append(h('button', { type: 'button', class: 'measure-group-empty measure-unset', id: 'flake-epa-unset', onclick: () => api.openEdgeSampling() }, h('span', { class: 'measure-group-title' }, 'EPA'), h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, t('sampling.unset'))));
      else if (angles) epaBox.append(table('epa', 'EPA'));
      if (angles?.bulb.pcts.length) bulbBox.append(table('bulb', t('flake.table.bulb')));
      anglesRest.append(measureList(row('ipa', undefined, false), row('psia', undefined, false)));
    }, [before, anglesHead, epaBox, bulbBox, anglesRest, after]);
    // (the list was built anew round the buttons: the keyboard's focus stays on them)
    onMethod?.focus();
    flash();
  };
  refresh('all');
  const ofType = (type: SpecimenType) => type === 'flake';
  return { el, refresh, visible: () => ofType(api.store.state.specimen.type), ofType };
}

/** A flake's technological axis (annotate mode): one row as any other object's (a chip, its name, why it gives no frame, delete). */
function axisSection(api: AppApi): Section {
  const { el, body } = section('axis', t('sec.axis'));
  const list = h('ol', { class: 'arrow-list', id: 'axis-list' });
  body.append(list);
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'flake', 'specimen', 'selection'].includes(kind)) return;
    const a = api.store.state.flake.axis;
    list.hidden = !a;
    clear(list);
    if (!a) return;
    const selected = api.selection.id === a.id;
    const status = a.failure ? h('span', { class: 'pill pill-warn', id: 'axis-status' }, t(`axis.${a.failure}`)) : null;
    // (deleting it does not select it first)
    const del = deleteButton('axis-delete', () => deleteTechnologicalAxis(api.store));
    del.addEventListener('click', (e) => e.stopPropagation());
    list.append(
      h(
        'li',
        { class: `arrow-row axis-row${selected ? ' is-selected' : ''}`, id: 'axis-row', role: 'option', 'aria-selected': String(selected), onclick: () => api.selection.set(a.id) },
        h('span', { class: 'chip', style: `--chip:${selected ? ARROW_COLORS.selected : ARROW_COLORS.axis}` }),
        h('span', { class: 'arrow-meta' }, t('sec.axis')),
        status,
        del,
      ),
    );
  };
  refresh('all');
  const ofType = (type: SpecimenType) => type === 'flake';
  return { el, refresh, visible: () => ofType(api.store.state.specimen.type), ofType };
}

/** Retouch layers in the chart: the hue deepens toward the edge, and each has its own dashes too. */
const LAYER_DASHES = ['', '6 3', '2 3', '8 3 2 3', '1 3'];

/**
 * The edge angles (measure mode): every curve of the specimen, each with a box that says whether its angles are measured; the distances they
 * are taken at; and, once a curve is measured at one, the results of the curve shown.
 */
function edgeAngleSection(api: AppApi): Section {
  // beside the title: that there is no curve, and that without a stated unit no millimetres can be converted and nothing is measured
  const none = h('span', { class: 'measure-group-empty', id: 'edge-no-curves', hidden: true }, h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, t('edge.noCurves')));
  const status = h('span', { class: 'pill pill-warn', id: 'edge-no-unit', hidden: true }, t('edge.noUnit'));
  tip(status, t('edge.noUnitWhy'));
  const { el, body } = section('edge-angle', t('sec.edgeAngle'), status);
  status.before(none);
  const list = h('ol', { class: 'arrow-list num-list has-boxes', id: 'edge-angle-list', role: 'listbox', 'aria-label': t('sec.edgeAngle') });
  // one method at a time: the chart, the colours of the edge (all of them are exported)
  const method = segmented('edge-method', null, EDGE_ANGLE_METHODS.map((m) => ({ value: m, label: t(`edge.method.${m}`) })), api.edgeMethod, (v) => api.setEdgeMethod(v as EdgeAngleMethod));
  const sampling = new SamplingBlock(api, 'edge');
  const chart = new EdgeAngleChart();
  chart.el.hidden = true;
  const edgeView = edgeChoice('edge-view', () => refresh('edge'));
  const results = h('div', { class: 'edge-results', id: 'edge-results' }, method.el, edgeView.el, chart.el);
  body.append(list, sampling.el, results);
  watchHints(api, list);
  /** The curve the chart is of. */
  const current = () => api.edgeCurveShown();
  // a station's surface average: the two groups of triangles it took, on the model (a press fixes them)
  const surfaceKey = (v: { station: number; series: string }) => (api.edgeMethod === 'surface_average' ? `edgesfa:${current()}|${v.station}|${v.series}` : null);
  chart.onHover = (v) => api.hoverHint(v && surfaceKey(v));
  chart.onPress = (v) => {
    const key = surfaceKey(v);
    if (key) api.pinHint(key);
  };
  // a press on the chart: that station's section
  chart.onPick = (position) => {
    const id = current(), k = id ? (api.edgeAngleResult(id)?.stations.findIndex((s) => s.position === position) ?? -1) : -1;
    if (k >= 0) api.setEdgeStation(id!, k);
  };
  const placeCursor = () => {
    const at = api.edgeStationNow();
    chart.setCursor(at && at.curveId === current() ? at.position : null);
  };
  /** Why a side has no triangles in the surface average's slab at a distance, when the mesh is too coarse for that (null: it is not). */
  const tooCoarse = (pct: number): string | null => {
    const mm = api.coarseMesh(pct);
    return mm === null ? null : t('edge.empty.coarse', { n: fmtNum(mm, 2) });
  };
  /** Why none of these stations has an angle by a method at a distance. */
  const noAngle = (edge: EdgeAngleResult, stations: readonly number[], m: EdgeAngleMethod, pct: number): string => {
    if (!stations.length) return t('edge.empty.noStations');
    if (api.meshOpen()) return t('sampling.open');
    if (m !== 'surface_average') return t('edge.empty.tooShort');
    return (stations.some((k) => edge.stations[k].point) ? tooCoarse(pct) : null) ?? t('edge.empty.oneSide');
  };
  /** The line of the selected curve: the method and the distance shown. */
  const chartSeries = (edge: EdgeAngleResult, m: EdgeAngleMethod, pct: number): ChartSeries[] => {
    const i = edge.pcts.indexOf(pct);
    if (i < 0) return [];
    const label = fmtPct(pct);
    return [{ id: String(pct), key: label, label, color: 'var(--series-1)', values: edge.stations.map((s) => s[m][i]), ...(m === 'surface_average' ? { why: (k: number) => (edge.stations[k].point ? tooCoarse(pct) : null) } : {}) }];
  };
  /** A curve's row. The rows are kept while the curves are the same ones: results come in one curve after another, and a box pressed meanwhile stays the box it was. */
  const curveRow = (id: string) => {
    const box = h('input', { type: 'checkbox', class: 'plane-eye', id: `edge-measure-${id}` }) as HTMLInputElement;
    // (it does not select the row)
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('change', () => setCurveEdgeAngle(api.store, id, box.checked));
    const chip = h('span', { class: 'chip chip-line' }), label = h('span', { class: 'arrow-id mono' }), meta = h('span', { class: 'arrow-meta' });
    const [value, unit] = valueCells(['', '']);
    const row = h('li', { class: 'arrow-row', role: 'option', 'data-id': id, onclick: () => api.selection.set(id) }, box, chip, label, meta, value, unit);
    const show = (c: Curve, on: boolean, stations: number, selected: boolean, boxLabel: string) => {
      box.checked = on;
      box.title = boxLabel;
      box.setAttribute('aria-label', `${boxLabel} ${c.label}`);
      chip.style.setProperty('--chip', curveColor(c));
      label.textContent = c.label;
      meta.textContent = fieldText(CURVE_FIELDS[0], c.attributes.type);
      value.textContent = stations ? fmtCount(stations) : on ? MISSING : '';
      unit.textContent = stations ? t(stations === 1 ? 'edge.stations.one' : 'edge.stations.n', { n: '' }).trim() : '';
      row.setAttribute('aria-selected', String(selected));
      if (stations) hintRow(row, `edge:${id}`);
      else {
        delete row.dataset.hint;
        row.removeAttribute('tabindex');
        row.classList.remove('is-hinted', 'is-pinned');
      }
    };
    return { id, el: row, show };
  };
  let rows: Array<ReturnType<typeof curveRow>> = [];
  const refresh = (kind: RefreshKind) => {
    if (kind === 'edgeStation') placeCursor();
    if (!['all', 'mesh', 'curves', 'regions', 'selection', 'specimen', 'edge', 'figure', 'sampling', 'measure'].includes(kind)) return;
    const st = api.store.state;
    sampling.refresh();
    const measured = st.curves.filter((c) => measuresEdgeAngle(c, st.specimen.type));
    // no distance or no curve measured, no angles
    results.hidden = !st.sampling.edge.values.length || !measured.length;
    none.hidden = st.curves.length > 0;
    el.classList.toggle('is-empty', !st.curves.length);
    status.hidden = !!st.specimen.unit;
    method.set(api.edgeMethod);
    const sel = api.selection.id;
    list.hidden = !st.curves.length;
    if (rows.length !== st.curves.length || rows.some((r, i) => r.id !== st.curves[i].id)) {
      rows = st.curves.map((c) => curveRow(c.id));
      list.replaceChildren(...rows.map((r) => r.el));
    }
    const boxLabel = t('curves.edgeAngle');
    st.curves.forEach((c, i) => {
      const on = measured.includes(c);
      rows[i].show(c, on, on ? (api.edgeAngleResult(c.id)?.stations.length ?? 0) : 0, c.id === sel, boxLabel);
    });
    api.paintHintRows();
    const id = current();
    const shown = id ? api.edgeAngleResult(id) : null;
    const m = api.edgeMethod;
    const chosen = api.samplingPick('edge');
    const stretches = edgeView.update(shown && id ? api.workingEdgesOn(id) : []);
    chart.set(
      shown
        ? {
            positions: shown.stations.map((s) => s.position),
            length: shown.length,
            unit: st.specimen.unit,
            series: chosen === null ? [] : chartSeries(shown, m, chosen),
            edges: stretches.edges,
            view: stretches.view,
            // (not before the distance is measured)
            ...(chosen !== null && shown.pcts.includes(chosen) ? { empty: (stations: readonly number[]) => noAngle(shown, stations, m, chosen) } : {}),
          }
        : null,
    );
    placeCursor();
  };
  refresh('all');
  return { el, refresh };
}

/**
 * The waviness and roughness of the closed edges among the curves whose angles are measured, and how much of each is sharp: a row for each
 * of these curves. One that has no such values says why in their place; when none has any, and all for one reason, a line does.
 */
function edgeSinuositySection(api: AppApi): Section {
  const { el, body } = section('edge-sinuosity', t('sec.edgeSinuosity'));
  const box = h('div', { class: 'measure-groups', id: 'edge-sinuosity' });
  body.append(box);
  watchHints(api, box);
  const flash = valueFlash(api, box);
  const measured = () => api.store.state.curves.filter((c) => measuresEdgeAngle(c, api.store.state.specimen.type));
  const rowOf = (c: Curve, r: EdgeSinuosity | null, why: string | undefined) => {
    const cell = (what: SinuosityItem, more: Partial<MeasureCell> = {}): MeasureCell => ({ id: `sinuosity-${c.id}-${what}`, hint: `sinuosity:${c.id}|${what}`, value: r?.[what] ?? null, label: `${c.label} ${t(`sinuosity.${what}`)}`, ...(r ? {} : { text: '…' }), ...more });
    const sharp = cell('sharp', r ? { text: fmtShare(r.sharp) } : {});
    // (open: nothing at all; no sharp part: 0% of it is)
    const cells = !why ? [cell('waviness'), cell('roughness'), sharp] : r?.sharp == null ? [cell('waviness', { reason: why, span: 3 })] : [cell('waviness', { reason: why, span: 2 }), sharp];
    return { head: [h('span', { class: 'chip chip-line', style: `--chip:${curveColor(c)}` }), h('span', { class: 'mono' }, c.label)], cells };
  };
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'curves', 'specimen', 'sinuosity'].includes(kind)) return;
    rebuildHints(api, box, () => {
      const rows = measured().map((c) => {
        const r = api.edgeSinuosity(c.id);
        return { c, r, why: r?.empty ? t(`sinuosity.reason.${r.empty}`) : undefined };
      });
      const one = oneReason(rows.map(({ r }) => r?.sharp ?? null), rows.map(({ why }) => why));
      if (one) box.append(emptyLine(one, 'edge-sinuosity-empty'));
      else if (rows.length) box.append(measureTable('edge-sinuosity-table', t('sinuosity.unit'), 'percent', [t('sinuosity.waviness'), t('sinuosity.roughness'), t('sinuosity.sharp')], rows.map(({ c, r, why }) => rowOf(c, r, why))));
    });
    flash();
  };
  refresh('all');
  return { el, refresh, visible: () => measured().length > 0 };
}

/** The lines of a curve's retouch layers in a method: one per layer and side of the edge. */
function layerSeries(api: AppApi, retouch: RetouchAngleResult, m: EdgeChartMethod): ChartSeries[] {
  const info = api.regionInfo();
  const st = api.store.state;
  const lines = new Map<string, { layer: number; side: string; values: Array<number | null> }>();
  retouch.stations.forEach((s, k) => {
    for (const x of s.stretches) {
      const side = info?.results.find((r) => r.id === x.region)?.parent ?? '';
      const id = `${x.layer}|${side}`;
      let line = lines.get(id);
      if (!line) lines.set(id, (line = { layer: x.layer, side, values: retouch.stations.map(() => null) }));
      line.values[k] ??= x[m];
    }
  });
  const out: ChartSeries[] = [];
  const seen = new Set<number>();
  for (const line of [...lines.values()].sort((a, b) => a.layer - b.layer)) {
    const key = t('edge.layer', { n: line.layer });
    const parent = st.regions.find((r) => r.id === line.side)?.label;
    const slot = Math.min(line.layer, RETOUCH_LAYERS.length);
    out.push({ id: `L${line.layer}`, key, label: parent ? `${key} (${parent})` : key, color: `var(--layer-${slot})`, dash: LAYER_DASHES[slot - 1], faint: seen.has(line.layer), values: line.values });
    seen.add(line.layer);
  }
  return out;
}

/** The four indices of the retouch card, each in a large cell (2 × 2). */
const RETOUCH_SCORES = [
  { id: 'retouch-erp', label: 'retouch.erp', key: 'erp' },
  { id: 'retouch-giur', label: 'retouch.giur', key: 'giur' },
  { id: 'retouch-invasiveness', label: 'retouch.invasiveness', key: 'invasiveness' },
  { id: 'retouch-perimeter', label: 'retouch.perimeterTotal', key: 'retouch_perimeter' },
] as const satisfies ReadonlyArray<{ id: string; label: string; key: RetouchSummaryKey }>;

/**
 * The indices of a flake (retouch mode): ERP, GIUR, invasiveness and the retouched perimeter in four large cells, the sixteen
 * segments by their scores, the edge curvature, and each working edge's own (a row each). What else the indices hold (the volume
 * removed, the share interpolated, the stations used, the continuous invasiveness, the perimeter by face, R3, R6) goes to the
 * exports only. All of it empty for one reason: one line that says why.
 */
function retouchIndicesSection(api: AppApi): Section {
  const { el, body } = section('retouch-indices', t('sec.retouchIndices'));
  const scores = h('div', { class: 'score-cells retouch-scores', id: 'retouch-scores' });
  const values = h('dl', { class: 'num-grid', id: 'retouch-values' });
  const empty = h('div', { class: 'measure-group-empty', id: 'retouch-empty', hidden: true });
  const cells: HTMLButtonElement[] = [];
  const cell = (n: number, wide: boolean) => {
    const b = h('button', { type: 'button', class: `retouch-cell${wide ? ' is-wide' : ''}`, id: `retouch-cell-${n}`, 'data-segment': n, 'aria-pressed': 'false', onclick: () => api.focusPlanSegment(n) }, String(n)) as HTMLButtonElement;
    cells[n - 1] = b;
    return b;
  };
  // Clarkson's order: the distal end above, the proximal below, left and right between them
  const grid = (face: 'dorsal' | 'ventral', base: number) =>
    h('div', { class: 'retouch-grid-face' }, h('span', { class: 'retouch-grid-title' }, t(`retouch.face.${face}`)), h('div', { class: 'retouch-grid', id: `retouch-grid-${face}` }, cell(base + 8, true), cell(base + 6, false), cell(base + 7, false), cell(base + 4, false), cell(base + 5, false), cell(base + 2, false), cell(base + 3, false), cell(base + 1, true)));
  const grids = h('div', { class: 'retouch-grids' }, grid('dorsal', 0), grid('ventral', 8));
  // each segment by its score: none, part (pale amber), all (amber)
  const paint = () => {
    const rows = api.retouchResult()?.indices.penetration ?? [];
    cells.forEach((b, i) => {
      const score = rows[i]?.score ?? 0;
      b.style.background = score > 0 ? (score >= 1 ? 'var(--accent)' : 'var(--accent-soft)') : '';
      b.classList.toggle('is-full', score > 0.6);
      b.dataset.score = String(rows[i]?.score ?? '');
      b.setAttribute('aria-pressed', String(api.planMark() === i + 1));
    });
  };
  // each working edge's own values; a press goes to it, and draws it on the plan
  const edgeRows = h('tbody', { id: 'working-edge-rows' });
  const edgeTable = h(
    'table',
    { class: 'retouch-table', id: 'working-edge-table' },
    h('thead', {}, h('tr', {}, ...['label', 'erp', 'giur', 'perimeter', 'curvature'].map((k) => h('th', {}, t(`retouch.edge.${k}`))))),
    edgeRows,
  );
  const paintEdges = () => {
    const shown = api.retouchResult() ? api.workingEdgeDetails() : [];
    edgeTable.hidden = !shown.length;
    clear(edgeRows);
    shown.forEach((d, i) => {
      const r = d.row;
      const value = (v: number | null, key: EdgeRetouchKey) => {
        const c = h('td', { class: 'num' }, fmtQuantity('ratio', v));
        const why = v === null ? d.reasons[key] : undefined;
        if (why) tip(c, t(`retouch.empty.${why}`));
        return c;
      };
      edgeRows.append(
        h(
          'tr',
          { id: `working-edge-row-${i}`, 'data-id': r.id, class: api.planEdge() === r.id ? 'is-selected' : '', onclick: () => api.focusWorkingEdge(r.id) },
          h('td', { class: 'mono' }, r.label || (api.store.curve(r.curveId)?.label ?? '')),
          value(r.erp, 'erp'),
          value(r.giur, 'giur'),
          value(r.retouch_perimeter, 'retouch_perimeter'),
          value(r.edge_curvature, 'edge_curvature'),
        ),
      );
    });
  };
  body.append(empty, scores, grids, values, edgeTable);
  let shownKey: unknown = null;
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'retouch', 'specimen', 'figure'].includes(kind)) return;
    const r = api.retouchResult();
    paint();
    paintEdges();
    // no retouch region at all: one line (the indices are 0 by definition, and exported so)
    const unmarked = !api.store.state.regions.some((x) => x.type === 'retouch');
    if (unmarked) edgeTable.hidden = true;
    // the cells stay under the pointer, with their tips, as long as what they say does
    const key = JSON.stringify([unmarked, r?.indices.erp, r?.indices.giur, r?.indices.invasiveness, r?.indices.retouch_perimeter, r?.indices.edge_curvature, r?.reasons]);
    if (key === shownKey) return;
    shownKey = key;
    clear(scores);
    clear(values);
    clear(empty);
    if (unmarked) {
      empty.hidden = false;
      scores.hidden = grids.hidden = values.hidden = true;
      empty.append(h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, t('retouch.unmarked')));
      return;
    }
    const why = (k: RetouchSummaryKey) => {
      const reason = (r?.indices[k] ?? null) === null ? r?.reasons[k] : undefined;
      return reason ? t(`retouch.empty.${reason}`) : undefined;
    };
    // nothing at all, for the one reason: one line
    const keys: RetouchSummaryKey[] = [...RETOUCH_SCORES.map((s) => s.key), 'edge_curvature'];
    const one = r ? oneReason(keys.map((k) => r.indices[k] ?? null), keys.map(why)) : null;
    empty.hidden = !one;
    scores.hidden = grids.hidden = values.hidden = !!one;
    if (one) {
      empty.append(h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, one));
      return;
    }
    for (const s of RETOUCH_SCORES) {
      const v = r?.indices[s.key] ?? null;
      const c = h(
        'div',
        { class: `score-cell${v === null ? ' is-missing' : ''}`, id: `${s.id}-cell` },
        h('span', { class: 'score-label' }, t(s.label)),
        h('span', { class: 'score-value', id: s.id }, v === null ? MISSING : fmtQuantity('ratio', v)),
      );
      const w = why(s.key);
      if (w) tip(c, w);
      scores.append(c);
    }
    const curvature = r?.indices.edge_curvature ?? null;
    const row = numRow(t('retouch.curvature'), fmtQuantity('ratio', curvature), '', 'retouch-curvature');
    if (curvature === null) row.classList.add('is-missing');
    const w = why('edge_curvature');
    if (w) tip(rowCells(row).value, w);
    values.append(row);
  };
  refresh('all');
  return { el, refresh };
}

/**
 * The length the original surface lines are fitted to, in % of the specimen's size, shared in the folder. As it is typed only the section
 * shows what it would take; Enter, or leaving the box, writes it, and Escape puts it back.
 */
function retouchParamsSection(api: AppApi): Section {
  const { el, body } = section('retouch-params', t('sec.retouchParams'));
  const stored = () => api.store.state.sampling.retouch_fit_pct;
  const box = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id: 'retouch-fit-value', class: 'ctl-input mono' }) as HTMLInputElement;
  const length = h('span', { class: 'mono', id: 'retouch-fit-length' });
  const coarse = h('span', { class: 'mono sampling-warn', id: 'retouch-fit-coarse' }, `⚠ ${t('sampling.coarse')}`);
  const reset = h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'retouch-fit-default', onclick: () => setRetouchFitPct(api.store, ORIGINAL_FIT_DEFAULT_PCT) }, t('retouch.fit.default'));
  /** What the box says, being typed: a length of its own (null: none, or no percentage). */
  const typed = () => (document.activeElement === box && box.value !== String(stored()) ? parsePct(box.value) : null);
  const show = () => {
    if (document.activeElement !== box) box.value = String(stored());
    const v = document.activeElement === box ? parsePct(box.value) : stored();
    const u = api.store.state.specimen.unit;
    const { distance, coarse: tooCoarse } = v === null ? { distance: null, coarse: false } : api.fitLengthInfo(v);
    length.textContent = `= ${fmtSampling(distance, u)}${distance !== null && u ? ` ${u}` : ''}`;
    coarse.hidden = !tooCoarse;
    reset.hidden = stored() === ORIGINAL_FIT_DEFAULT_PCT;
  };
  tips.attach(length, () => (api.meshOpen() ? { label: t('sampling.open') } : null));
  /** Nothing is being typed any more: `write`: what was goes into the settings, when it is a percentage. */
  const settle = (write: boolean) => {
    const v = write ? parsePct(box.value) : null;
    box.classList.remove('is-invalid');
    api.typeFitPct(null);
    if (v !== null) setRetouchFitPct(api.store, v);
    box.value = String(stored());
    show();
  };
  box.addEventListener('input', () => {
    box.classList.remove('is-invalid');
    api.typeFitPct(typed());
    show();
  });
  box.addEventListener('blur', () => settle(true));
  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const key = e.key.toLowerCase();
    if (e.key === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      e.stopPropagation();
      if (parsePct(box.value) === null) box.classList.add('is-invalid');
      else settle(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      settle(false);
    } else if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y') && box.value === String(stored())) {
      // nothing typed to undo: the settings are
      e.preventDefault();
      e.stopPropagation();
      if (key === 'y' || e.shiftKey) api.store.history.redo();
      else api.store.history.undo();
      box.value = String(stored());
    }
  });
  const line = h('div', { class: 'retouch-fit-line' }, h('label', { class: 'ctl-label', for: 'retouch-fit-value' }, t('retouch.fit')), box, h('span', { class: 'mono' }, '%'), length, coarse, reset);
  body.append(h('div', { class: 'retouch-fit-row' }, line, sharedMark('retouch-fit-shared')));
  const refresh = (kind: RefreshKind) => {
    if (['all', 'mesh', 'measure', 'sampling', 'specimen'].includes(kind)) show();
  };
  refresh('all');
  return { el, refresh };
}

/** Each retouch region along the edge: a click goes to the middle of its stretch, and selects it. */
function retouchSegmentsSection(api: AppApi): Section {
  const { el, body } = section('retouch-segments', t('sec.retouchSegments'));
  const rows = h('tbody', { id: 'retouch-segment-rows' });
  const table = h(
    'table',
    { class: 'retouch-table', id: 'retouch-segment-table' },
    h('thead', {}, h('tr', {}, ...['label', 'layer', 'face', 'length'].map((k) => h('th', {}, t(`retouch.seg.${k}`))))),
    rows,
  );
  body.append(table);
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'retouch', 'regions', 'selection', 'specimen', 'figure', 'curves'].includes(kind)) return;
    const st = api.store.state;
    const segments = api.retouchResult()?.indices.segments ?? [];
    table.hidden = !segments.length;
    clear(rows);
    segments.forEach((s, i) => {
      rows.append(
        h(
          'tr',
          { id: `retouch-segment-${i}`, class: api.selection.id === s.region ? 'is-selected' : '', onclick: () => api.focusRetouchSegment(i) },
          h('td', { class: 'mono' }, st.regions.find((r) => r.id === s.region)?.label ?? ''),
          h('td', { class: 'num' }, String(s.layer)),
          h('td', {}, s.face ? t(`retouch.face.${s.face}`) : MISSING),
          h('td', { class: 'num' }, fmtQuantity('length', s.length)),
        ),
      );
    });
  };
  refresh('all');
  return { el, refresh };
}

/** The retouch layers along a curve (retouch mode): which curve, which method, which layer; a line at the current station, a press moves it. */
function retouchAnglesSection(api: AppApi): Section {
  const { el, body } = section('retouch-angles', t('sec.retouchAngles'));
  const list = h('ol', { class: 'arrow-list num-list', id: 'retouch-angle-list', role: 'listbox', 'aria-label': t('sec.retouchAngles') });
  const method = segmented('retouch-method', null, RETOUCH_ANGLE_METHODS.map((m) => ({ value: m, label: t(`edge.method.${m}`) })), api.retouchMethod, (v) => api.setRetouchMethod(v as EdgeChartMethod));
  const seriesBox = h('div', { id: 'retouch-series-box' });
  let seriesKey = '';
  let seriesControl: ReturnType<typeof segmented> | null = null;
  const chart = new EdgeAngleChart('retouch');
  chart.el.hidden = true;
  chart.onPick = (p) => {
    const s = api.retouchStationNow();
    if (s) api.moveRetouchPosition(s.curveId, p);
  };
  const edgeView = edgeChoice('retouch-view', () => refresh('edge'));
  body.append(list, method.el, seriesBox, edgeView.el, chart.el);
  const measured = () => api.store.state.curves.filter((c) => api.retouchAngleResult(c.id));
  const refresh = (kind: RefreshKind) => {
    const now = api.retouchStationNow();
    if (kind === 'station') {
      chart.setCursor(now?.position ?? null);
      // another curve: its chart
      if ((now?.curveId ?? '') === list.dataset.curve) return;
    } else if (!['all', 'mesh', 'curves', 'regions', 'specimen', 'edge', 'figure', 'retouch'].includes(kind)) return;
    const curves = measured();
    list.dataset.curve = now?.curveId ?? '';
    list.hidden = !curves.length;
    clear(list);
    for (const c of curves) {
      list.append(
        h(
          'li',
          { class: 'arrow-row', role: 'option', 'aria-selected': String(c.id === now?.curveId), 'data-id': c.id, onclick: () => api.useRetouchCurve(c.id) },
          h('span', { class: 'chip chip-line', style: `--chip:${curveColor(c)}` }),
          h('span', { class: 'arrow-id mono' }, c.label),
          h('span', { class: 'arrow-meta' }, fieldText(CURVE_FIELDS[0], c.attributes.type)),
        ),
      );
    }
    const retouch = now ? api.retouchAngleResult(now.curveId) : null;
    const edge = now ? api.edgeAngleResult(now.curveId) : null;
    method.set(api.retouchMethod);
    (method.el as HTMLElement).hidden = !retouch;
    const all = retouch ? layerSeries(api, retouch, api.retouchMethod) : [];
    const options = [...new Map(all.map((s) => [s.id, s.key])).entries()];
    const key = options.map((o) => o.join(':')).join();
    if (key !== seriesKey) {
      seriesKey = key;
      clear(seriesBox);
      seriesControl = options.length ? segmented('retouch-series', null, [{ value: 'all', label: t('edge.series.all') }, ...options.map(([value, label]) => ({ value, label }))], api.retouchSeries, (v) => api.setRetouchSeries(v)) : null;
      if (seriesControl) seriesBox.append(seriesControl.el);
    }
    const chosen = options.some(([id]) => id === api.retouchSeries) ? api.retouchSeries : 'all';
    seriesControl?.set(chosen);
    seriesBox.hidden = !seriesControl;
    const stretches = edgeView.update(retouch && now ? api.workingEdgesOn(now.curveId) : []);
    chart.set(
      retouch && edge
        ? { positions: retouch.stations.map((s) => s.position), length: edge.length, unit: api.store.state.specimen.unit, series: all.filter((s) => chosen === 'all' || s.id === chosen), edges: stretches.edges, view: stretches.view }
        : null,
    );
    chart.setCursor(now?.position ?? null);
  };
  refresh('all');
  return { el, refresh, visible: () => measured().length > 0 };
}

function measureManualSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('measure-manual', t('sec.measureManual'), badge);
  const list = h('ol', { class: 'arrow-list num-list', id: 'measure-list', role: 'listbox', 'aria-label': t('sec.measureManual') });
  const del = deleteButton('measure-delete', () => api.selection.id && deleteMeasurement(api.store, api.selection.id));
  const actions = h('div', { class: 'btn-row' }, del);
  body.append(list, actions);
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'measurements', 'selection', 'specimen'].includes(kind)) return;
    const st = api.store.state;
    setCount(badge, st.measurements.length);
    list.hidden = st.measurements.length === 0;
    clear(list);
    const sel = api.selection.id;
    for (const m of st.measurements) {
      const isSel = m.id === sel;
      const li = list.appendChild(
        h(
          'li',
          { class: 'arrow-row measure-row', role: 'option', 'aria-selected': String(isSel), 'data-id': m.id, onclick: () => api.selection.set(m.id) },
          h('span', { class: 'chip chip-line', style: `--chip:${isSel ? MEASURE_COLORS.selected : MEASURE_COLORS.line}` }),
          h('span', { class: 'arrow-id mono' }, m.label),
          h('span', { class: 'arrow-meta' }, t(`measure.type.${m.type}`)),
          ...valueCells(measurementParts(m, st.specimen.unit)),
        ),
      );
      if (isSel) requestAnimationFrame(() => revealInList(list, li));
    }
    const selected = !!(sel && api.store.measurement(sel));
    actions.hidden = !selected;
  };
  refresh('all');
  return { el, refresh };
}

const regionTypeText = (type: string): string => fieldText(REGION_FIELDS[0], type);

/** What a plane is fitted to, in the list and the reference's: "Core edge", "Whole model", "Scar" (a group's type; its count comes after it). */
function planeText(p: Plane, curves: readonly Curve[]): string {
  if (p.method === 'each_region') return regionTypeText(p.regionType ?? '');
  return onCoreEdge(p, curves) ? fieldText(CURVE_FIELDS.find((x) => x.key === 'type')!, 'core_edge') : t(`plane.short.${p.method}`);
}

/** The same of what the menu offers: with an ellipsis where the user goes on to choose. */
const planeChoiceText = (c: PlaneChoice): string | HTMLElement =>
  c.key === 'core_edge'
    ? fieldText(CURVE_FIELDS.find((x) => x.key === 'type')!, 'core_edge')
    : c.key === 'each_region'
      ? nameCount(regionTypeText(c.regionType ?? ''), c.count ?? 0)
      : t(c.key === 'curves' || c.key === 'region' ? `plane.choose.${c.key}` : `plane.short.${c.key}`);

/** A name and how many there are ("Scar · 18"): a long name is cut, never the number. */
const nameCount = (name: string, n: number): HTMLElement => h('span', { class: 'name-count' }, h('span', {}, name), ` · ${n}`);

function planesSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('planes', t('sec.planes'), badge);
  // what to fit is chosen as the plane is added
  const menu = h('div', { class: 'popover menu menu-left', id: 'plane-add-menu', role: 'menu', hidden: true });
  const fillMenu = () => {
    clear(menu);
    const choices = planeChoices(api.store.state);
    if (!choices.length) menu.append(h('p', { class: 'menu-empty' }, MISSING));
    for (const c of choices) {
      const type = c.regionType;
      menu.append(
        h('button', {
          type: 'button', class: 'menu-item', role: 'menuitem', id: `plane-add-${type === undefined ? c.key.replace(/_/g, '-') : `each-${Math.max(0, choices.filter((x) => x.regionType !== undefined).indexOf(c))}`}`, 'data-region-type': type,
          onclick: () => {
            api.popovers.close();
            api.addPlane(c);
          },
        }, planeChoiceText(c)),
      );
    }
  };
  const add = plusButton(t('plane.add'), () => {
    fillMenu();
    api.popovers.toggle(add, menu);
    // (it is long: from low in the sidebar it would open below the window)
    if (!menu.hidden) menu.scrollIntoView({ block: 'nearest' });
  }, 'plane-add');
  add.setAttribute('aria-haspopup', 'menu');
  const list = h('ol', { class: 'arrow-list', id: 'plane-list', role: 'listbox', 'aria-label': t('sec.planes') });
  const inspector = h('div', { class: 'inspector', id: 'plane-inspector' });
  const reference = h('div', { id: 'plane-reference-box', hidden: true });
  body.append(list, h('div', { class: 'menu-wrap' }, add, menu), inspector, reference);

  /** What the groups' angles are exported against, once there is a group. */
  const renderReference = () => {
    const st = api.store.state;
    clear(reference);
    reference.hidden = !st.planes.some((p) => p.method === 'each_region');
    if (reference.hidden) return;
    const single = st.planes.filter((p) => p.method !== 'each_region');
    const auto = referencePlane({ ...st, planeReference: 'auto' })?.label ?? t('plane.reference.autoNone');
    const options = [
      { value: 'auto', label: t('config.auto', { value: auto }) },
      { value: 'none', label: t('plane.reference.none') },
      ...single.map((p) => ({ value: p.id, label: `${p.label} · ${planeText(p, st.curves)}` })),
    ];
    // (the one chosen is deleted: the automatic one stands for it)
    const chosen = options.some((o) => o.value === st.planeReference) ? st.planeReference : 'auto';
    reference.append(selectRow('plane-reference', t('plane.reference'), options, chosen, (v) => setPlaneReference(api.store, v)).el);
  };

  const renderInspector = () => {
    clear(inspector);
    const id = api.selection.id;
    const p = id ? api.store.plane(id) : undefined;
    if (!p) return;
    const inputs = h('div', { class: 'plane-inputs', id: 'plane-inputs' });
    if (p.method === 'scar_starts') {
      const f = SCAR_FIELDS.find((x) => x.key === 'completeness');
      for (const o of f?.options ?? []) {
        const box = checkbox(`plane-use-${o.value}`, tl(o.label), !p.excludeCompleteness.includes(o.value), (on) => setPlaneExclusion(api.store, p.id, o.value, !on));
        inputs.append(box);
      }
    } else if (p.method === 'curves') {
      for (const c of api.store.state.curves) {
        const type = fieldText(CURVE_FIELDS.find((x) => x.key === 'type')!, c.attributes.type);
        inputs.append(checkbox(`plane-curve-${c.id}`, type !== MISSING ? `${c.label} · ${type}` : c.label, p.curveIds.includes(c.id), (on) => setPlaneCurve(api.store, p.id, c.id, on)));
      }
    } else if (p.method === 'region') {
      for (const r of regionsInUse(api.store.state)) inputs.append(checkbox(`plane-region-${r.id}`, `${r.label} · ${regionTypeText(r.type)}`, p.regionIds.includes(r.id), (on) => setPlaneRegion(api.store, p.id, r.id, on)));
    }
    const actions = h('div', { class: 'btn-row' });
    // (a group's planes face out of the model, and there is no one of them to look along)
    if (p.method !== 'each_region')
      actions.append(iconButton(ICONS.swap, t('plane.flip'), () => flipPlane(api.store, p.id), { id: 'plane-flip' }), iconButton(ICONS.target, t('plane.view'), () => api.viewAlongPlane(p.id), { id: 'plane-view' }));
    actions.append(deleteButton('plane-delete', () => deletePlane(api.store, p.id)));
    if (inputs.childElementCount) inspector.append(inputs);
    inspector.append(actions);
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'planes', 'selection', 'mesh', 'arrows', 'curves', 'regions', 'specimen'].includes(kind)) return;
    const st = api.store.state;
    const results = api.planeResults();
    setCount(badge, st.planes.length);
    add.disabled = !api.hasMesh();
    list.hidden = st.planes.length === 0;
    clear(list);
    const sel = api.selection.id;
    for (const p of st.planes) {
      const r = results.find((x) => x.id === p.id);
      const isSel = p.id === sel, group = p.method === 'each_region';
      const eye = h('input', { type: 'checkbox', class: 'plane-eye', title: t('plane.show'), 'aria-label': `${t('plane.show')} ${p.label}` }) as HTMLInputElement;
      eye.checked = p.visible;
      eye.addEventListener('click', (e) => e.stopPropagation());
      eye.addEventListener('change', () => setPlaneVisible(api.store, p.id, eye.checked));
      list.append(
        h(
          'li',
          { class: 'arrow-row plane-row', role: 'option', 'aria-selected': String(isSel), 'data-id': p.id, onclick: () => api.selection.set(p.id), ondblclick: () => api.viewAlongPlane(p.id) },
          h('span', { class: 'chip', style: `--chip:${planeColor(p.label)}` }),
          h('span', { class: 'arrow-id mono' }, p.label),
          h('span', { class: 'arrow-meta' }, group ? nameCount(planeText(p, st.curves), regionsInUse(st).filter((x) => x.type === p.regionType).length) : planeText(p, st.curves)),
          h('span', { class: 'arrow-len' }, r && !group && !r.valid ? t('plane.invalid') : ''),
          eye,
        ),
      );
    }
    renderInspector();
    renderReference();
  };
  refresh('all');
  return { el, refresh };
}

/** Where the specimen frame came from, in words: "Plane P1 · Arrow S1" (stored as `plane:P1; vertical:S1`). */
function frameSourceText(source: string): string {
  const part = (s: string): string | null =>
    s === 'view' ? t('frame.src.view') : s === 'technological_axis' ? t('frame.src.technological') : s === 'model' ? t('frame.src.model') : s === 'normals' ? t('frame.src.normals') : s === 'vertices' ? t('frame.src.vertices') : s === 'turned' ? t('frame.src.turned') : s.startsWith('plane:') ? t('frame.src.plane', { label: s.slice(6) }) : s.startsWith('vertical:') ? t('frame.src.vertical', { label: s.slice(9) }) : null;
  const parts = source.split('; ').map(part);
  return parts.every((p) => p !== null) ? parts.join(' · ') : t('frame.src.other');
}

function orientationSection(api: AppApi): Section {
  const status = h('span', { class: 'pill', id: 'frame-status' });
  const { el, body } = section('orientation', t('sec.orientation'), status);
  const btn = (id: string, label: string, onclick: () => void, kind = '') =>
    h('button', { type: 'button', class: `btn ${kind} btn-sm`.replace('  ', ' '), id, onclick }, label) as HTMLButtonElement;
  const fromView = btn('frame-from-view', t('frame.fromView'), () => api.setFrameFromView());
  // the model file's own axes; by the surface normals
  const fromModel = btn('frame-from-model', t('frame.fromModel'), () => api.setFrameFromModel());
  const fromNormals = btn('frame-from-normals', t('frame.fromNormals'), () => api.setFrameFromNormals());
  /** A button with a menu of items; when unusable it says why (a tooltip) instead of opening. */
  const menuButton = (id: string, label: string) => {
    const menu = h('div', { class: 'popover menu menu-left', id: `${id}-menu`, role: 'menu', hidden: true });
    let reason: string | null = null;
    const b = h('button', { type: 'button', class: 'btn btn-sm', id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => reason === null && api.popovers.toggle(b, menu) }, h('span', {}, label), icon(ICONS.chevron)) as HTMLButtonElement;
    tips.attach(b, () => (reason === null ? null : { label: reason }));
    const set = (items: Array<{ id: string; label: string; color?: string; pick: () => void }>, why: string | null) => {
      reason = why;
      b.setAttribute('aria-disabled', String(why !== null));
      clear(menu);
      for (const it of items)
        menu.append(
          h('button', { type: 'button', class: 'menu-item', role: 'menuitem', id: `${id}-${it.id}`, onclick: () => (api.popovers.close(), it.pick()) }, it.color ? h('span', { class: 'chip', style: `--chip:${it.color}` }) : null, h('span', { class: 'mono' }, it.label)),
        );
    };
    return { el: h('div', { class: 'menu-wrap' }, b, menu), set };
  };
  const fromPlane = menuButton('frame-from-plane', t('frame.fromPlane'));
  const vertical = menuButton('frame-vertical', t('frame.vertical'));
  const iconBtn = (id: string, ic: string, label: string, onclick: () => void) => {
    const b = h('button', { type: 'button', class: 'icon-btn', id, 'aria-label': label, onclick }, icon(ic)) as HTMLButtonElement;
    tip(b, label);
    return b;
  };
  const turnBtn = (id: string, ic: string, label: string, deg: number, axis: FrameAxis = 'z') => iconBtn(id, ic, label, () => api.turnFrame(deg, undefined, axis));
  // about Z (on the page), X (tipping toward or away from the viewer) and Y (turning left or right)
  const ccw = turnBtn('frame-rot-ccw', ICONS.rotateLeft, t('frame.ccw'), 90);
  const cw = turnBtn('frame-rot-cw', ICONS.rotateRight, t('frame.cw'), -90);
  const tiltForward = turnBtn('frame-tilt-forward', ICONS.tiltForward, t('frame.tiltForward'), 90, 'x');
  const tiltBack = turnBtn('frame-tilt-back', ICONS.tiltBack, t('frame.tiltBack'), -90, 'x');
  const swivelLeft = turnBtn('frame-swivel-left', ICONS.swivelLeft, t('frame.swivelLeft'), -90, 'y');
  const swivelRight = turnBtn('frame-swivel-right', ICONS.swivelRight, t('frame.swivelRight'), 90, 'y');
  const flip = iconBtn('frame-flip', ICONS.flip, t('frame.flip'), () => api.flipFrame());
  /** Fine turning: keep turning the frame the slider started from, then let the slider go back to 0. `sign`: which way is +. */
  const fineSlider = (id: string, label: string, axis: FrameAxis, sign: number) => {
    let base: number[] | null = null;
    const s = slider({
      id,
      label,
      min: -45,
      max: 45,
      step: 0.5,
      value: 0,
      format: (v) => `${v > 0 ? '+' : ''}${v}°`,
      onInput: (v) => {
        const f = api.store.state.specimen.frame;
        if (!f) return;
        base ??= [...f.matrix];
        api.turnFrame(sign * v, base, axis);
      },
    });
    s.el.querySelector('input')?.addEventListener('change', () => {
      base = null;
      s.set(0);
    });
    return s;
  };
  // each row: the button to the slider's left, the one to its right, the slider; to the right: clockwise on the page; the top toward the viewer; the front to the right
  const fine = fineSlider('frame-fine', t('frame.fine'), 'z', -1);
  const fineX = fineSlider('frame-fine-x', t('frame.fineX'), 'x', 1);
  const fineY = fineSlider('frame-fine-y', t('frame.fineY'), 'y', 1);
  const view = btn('frame-view', t('frame.view'), () => api.viewFrame());
  const clearBtn = btn('frame-clear', t('frame.clear'), () => api.clearFrame(), 'btn-danger-line');
  // front view, vertical, turning: a label column and the controls
  body.append(
    h(
      'div',
      { class: 'frame-rows' },
      h('span', { class: 'ctl-label' }, t('frame.front')),
      h('div', { class: 'btn-row' }, fromView, fromPlane.el, fromModel, fromNormals),
      h('span', { class: 'ctl-label' }, t('frame.axis')),
      h('div', { class: 'btn-row' }, vertical.el),
      h('span', { class: 'ctl-label' }, t('frame.aboutZ')),
      h('div', { class: 'frame-turn' }, ccw, cw, fine.el),
      h('span', { class: 'ctl-label' }, t('frame.aboutX')),
      h('div', { class: 'frame-turn' }, tiltBack, tiltForward, fineX.el),
      h('span', { class: 'ctl-label' }, t('frame.aboutY')),
      h('div', { class: 'frame-turn' }, swivelLeft, swivelRight, fineY.el),
    ),
    h('div', { class: 'frame-foot' }, view, flip, clearBtn),
  );
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'specimen', 'planes', 'arrows'].includes(kind)) return;
    const st = api.store.state;
    const f = st.specimen.frame;
    status.textContent = f ? frameSourceText(f.source) : t('frame.none');
    status.classList.toggle('pill-set', !!f);
    const planes = api.planeResults().filter((p) => p.valid);
    fromPlane.set(
      planes.map((p) => ({ id: p.label, label: p.label, color: planeColor(p.label), pick: () => api.setFrameFromPlane(p.id) })),
      planes.length ? null : t('frame.noPlanes'),
    );
    const arrows = st.scars.filter((s) => s.vector);
    vertical.set(
      arrows.map((s) => ({ id: s.label, label: s.label, pick: () => api.setFrameVertical(s.id) })),
      !f ? t('frame.needFront') : arrows.length ? null : t('frame.noArrows'),
    );
    for (const b of [fromView, fromModel, fromNormals]) b.disabled = !api.hasMesh();
    for (const b of [ccw, cw, tiltForward, tiltBack, swivelLeft, swivelRight, flip, view, clearBtn]) b.disabled = !f;
    for (const s of [fine, fineX, fineY]) (s.el.querySelector('input') as HTMLInputElement).disabled = !f;
  };
  refresh('all');
  return { el, refresh };
}

function figureSection(api: AppApi): Section {
  const { el, body } = section('figure', t('sec.figure'));
  // what exporting now would give, drawn small (made in the present mode while this card is open)
  const previewImg = h('img', { id: 'fig-preview', alt: t('figure.preview') }) as HTMLImageElement;
  const previewBox = h('div', { class: 'fig-preview', id: 'fig-preview-box', hidden: true }, previewImg);
  const showPreview = () => {
    const url = api.figurePreview();
    previewBox.hidden = !url;
    if (url && previewImg.getAttribute('src') !== url) previewImg.src = url;
  };
  el.addEventListener('toggle', () => el.open && api.schedulePreview());
  const views = h('div', { class: 'fig-views', role: 'group', 'aria-label': t('figure.views') });
  const viewBoxes = FIGURE_VIEWS.map((v) => {
    const box = checkbox(`fig-view-${v}`, t(`figure.view.${v}`), api.figure.views.includes(v), (on) =>
      api.setFigure((f) => {
        f.views = FIGURE_VIEWS.filter((x) => (x === v ? on : f.views.includes(x)));
      }),
    );
    views.append(box);
    return box.querySelector('input') as HTMLInputElement;
  });
  const light = slider({
    id: 'fig-light',
    label: t('figure.light'),
    min: 5,
    max: 85,
    step: 1,
    value: api.figure.lightElevation,
    format: (v) => `${v}°`,
    onInput: (v) => api.setFigure((f) => (f.lightElevation = v)),
  });
  const overlay = (id: string, key: keyof FigureSettings['overlays'], label: string) =>
    checkbox(id, label, api.figure.overlays[key], (on) => api.setFigure((f) => (f.overlays[key] = on)));
  const scaleBarEl = overlay('fig-scalebar', 'scaleBar', t('figure.scaleBar'));
  // what the colours drawn stand for (off unless asked for)
  const legendEl = overlay('fig-legend', 'legend', t('figure.legend'));
  const overlayEls = [
    overlay('fig-arrows', 'arrows', t('figure.arrows')),
    overlay('fig-curves', 'curves', t('figure.curves')),
    overlay('fig-planes', 'planes', t('figure.planes')),
    overlay('fig-regions', 'regions', t('figure.regions')),
    overlay('fig-landmarks', 'landmarks', t('figure.landmarks')),
    overlay('fig-sections', 'sections', t('figure.sections')),
  ];
  const overlays = h('div', { class: 'fig-views', role: 'group', 'aria-label': t('figure.overlays') }, ...overlayEls, scaleBarEl, legendEl);
  const OVERLAY_KEYS = ['arrows', 'curves', 'planes', 'regions', 'landmarks', 'sections'] as const;
  const scale = segmented('fig-scale', t('figure.scale'), [
    { value: '0.5', label: '1:2' },
    { value: '1', label: '1:1' },
    { value: '2', label: '2:1' },
  ], String(api.figure.scale), (v) => api.setFigure((f) => (f.scale = Number(v))));
  const dpi = segmented('fig-dpi', t('figure.dpi'), [300, 600, 1200].map((d) => ({ value: String(d), label: `${d} dpi` })), String(api.figure.dpi), (v) =>
    api.setFigure((f) => (f.dpi = Number(v))),
  );
  // under the exported drawing (the screen stays as it is)
  const ground = segmented('fig-background', t('figure.background'), FIGURE_BACKGROUNDS.map((b) => ({ value: b, label: t(`figure.background.${b}`) })), api.figure.background, (v) =>
    api.setFigure((f) => (f.background = v as FigureBackground)),
  );
  // scale, resolution and background each on a line of its own, the choices of equal width
  for (const s of [scale, dpi, ground]) s.el.querySelector('.seg')?.classList.add('seg-equal');
  const sizeEl = h('dl', { class: 'meta' });
  const png = h('button', { type: 'button', class: 'btn', id: 'fig-png', onclick: () => api.exportFigure('png') }, 'PNG') as HTMLButtonElement;
  const svg = h('button', { type: 'button', class: 'btn', id: 'fig-svg', onclick: () => api.exportFigure('svg') }, 'SVG') as HTMLButtonElement;
  // with a folder open: one figure per model instead
  const all = checkbox('fig-folder', t('figure.folder'), api.figureFolder, (on) => (api.figureFolder = on));
  body.append(previewBox, views, light.el, overlays, scale.el, dpi.el, ground.el, sizeEl, h('div', { class: 'btn-row' }, png, svg, all));
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'mesh', 'figure', 'specimen', 'sections', 'workspace'].includes(kind)) return;
    const f = api.figure;
    viewBoxes.forEach((b, i) => (b.checked = f.views.includes(FIGURE_VIEWS[i])));
    overlayEls.forEach((el, i) => ((el.querySelector('input') as HTMLInputElement).checked = f.overlays[OVERLAY_KEYS[i]]));
    (legendEl.querySelector('input') as HTMLInputElement).checked = f.overlays.legend;
    light.set(f.lightElevation);
    scale.set(String(f.scale));
    dpi.set(String(f.dpi));
    ground.set(f.background);
    // without a stated unit there is no physical scale
    const unitStated = !!api.store.state.specimen.unit;
    (scaleBarEl.querySelector('input') as HTMLInputElement).disabled = !unitStated;
    for (const b of scale.el.querySelectorAll('button')) (b as HTMLButtonElement).disabled = !unitStated;
    for (const b of dpi.el.querySelectorAll('button')) (b as HTMLButtonElement).disabled = !unitStated;
    png.disabled = svg.disabled = !api.hasMesh() || !!api.batchInfo() || (!f.views.length && !api.store.state.sections.some((x) => x.inFigure));
    all.hidden = !api.workspaceInfo();
    (all.querySelector('input') as HTMLInputElement).checked = api.figureFolder;
    clear(sizeEl);
    const layout = api.hasMesh() && api.mode === 'present' ? api.figureLayout() : null;
    if (layout) {
      const size = layout.mmPerPx ? `${fmtNum(layout.width * layout.mmPerPx, 0)} × ${fmtNum(layout.height * layout.mmPerPx, 0)} mm · ` : '';
      sizeEl.append(...metaRow(t('figure.size'), h('span', { class: 'mono', id: 'fig-size' }, `${size}${layout.width} × ${layout.height} px`)));
    }
    showPreview();
  };
  refresh('all');
  return { el, refresh, preview: showPreview };
}

function regionsSection(api: AppApi, setType: (id: string, type: string) => void): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('regions', t('sec.regions'), badge);
  const list = h('ol', { class: 'arrow-list num-list', id: 'region-list', role: 'listbox', 'aria-label': t('sec.regions') });
  const inspector = h('div', { class: 'inspector', id: 'region-inspector' });
  const totals = h('dl', { class: 'num-grid', id: 'region-totals' });
  const facesOpen = h('span', { class: 'pill pill-warn', id: 'region-faces-open', hidden: true }, t('region.facesOpen'));
  tip(facesOpen, t('status.why.faces.open'));
  // the pieces of surface without a region: filled at once where it can be told with what, the others one after the other
  const canFill = h('span', { id: 'region-fill-can' });
  const pendingCount = h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'region-fill-pending', onclick: () => api.showPending() }) as HTMLButtonElement;
  const strips = h('span', { id: 'region-fill-strips' });
  const fill = h('button', { type: 'button', class: 'btn btn-sm', id: 'region-fill', onclick: () => void api.fillRegions() }, t('fill.do')) as HTMLButtonElement;
  for (const [on, off] of [['mouseenter', 'mouseleave'], ['focus', 'blur']] as const) {
    fill.addEventListener(on, () => api.previewFill(true));
    fill.addEventListener(off, () => api.previewFill(false));
  }
  const dots = [0, 1].map(() => h('span', { 'aria-hidden': 'true' }, '·'));
  const fillRow = h('div', { class: 'checks-row fill-row', id: 'region-fill-row', hidden: true }, h('span', { class: 'fill-counts' }, canFill, dots[0], pendingCount, dots[1], strips), fill);
  const pendingText = h('span', { class: 'ctl-label', id: 'region-pending-text' });
  const steps = [iconButton(ICONS.prev, t('fill.prev'), () => api.showPending(-1), { id: 'region-pending-prev' }), iconButton(ICONS.next, t('fill.next'), () => api.showPending(1), { id: 'region-pending-next' })] as HTMLButtonElement[];
  const pendingType = h('div', { id: 'region-pending-type' });
  const pendingBox = h('div', { class: 'inspector', id: 'region-pending', hidden: true }, h('div', { class: 'checks-row' }, pendingText, h('span', { class: 'btn-row fill-steps' }, ...steps)), pendingType);
  let pendingFor = '';
  const refreshFill = () => {
    const f = api.fillInfo(), at = f?.current ?? null;
    fillRow.hidden = !f || !(f.fill || f.pending || f.strips);
    canFill.textContent = f?.fill ? t('fill.can', { n: f.fill }) : '';
    pendingCount.textContent = f?.pending ? t('fill.pending', { n: f.pending }) : '';
    strips.textContent = f?.strips ? t('fill.strips', { n: f.strips }) : '';
    for (const x of [canFill, pendingCount, strips]) x.hidden = !x.textContent;
    dots[0].hidden = canFill.hidden || (pendingCount.hidden && strips.hidden);
    dots[1].hidden = pendingCount.hidden || strips.hidden;
    fill.hidden = !f?.fill;
    pendingBox.hidden = !at;
    if (f && at) pendingText.textContent = `${t('fill.pendingAt', { i: at.at, n: f.pending })} · ${t(`fill.why.${at.reason}`, { list: at.arrows.join(t('fill.listJoin')) })}`;
    for (const b of steps) b.disabled = (f?.pending ?? 0) < 2;
    // its type, while it is looked at (built anew for another piece only: a box being typed in stays)
    const type = api.store.state.specimen.type;
    const key = at?.active ? `${at.piece}|${at.at}|${type}` : '';
    if (key === pendingFor) return;
    pendingFor = key;
    clear(pendingType);
    if (key) pendingType.append(customField(api, REGION_FIELDS[0], 'pending-type', '', type, (v) => void api.setPendingType(v)).el);
  };
  body.append(fillRow, pendingBox, list, inspector, totals, facesOpen);
  const typeField = REGION_FIELDS[0];
  let builtFor = '';
  let noteInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let plyButton: HTMLButtonElement | null = null;
  const hiddenCount = titlePill(api, el, 'region-list-hidden');
  list.classList.add('has-eyes');
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'regions', 'selection', 'specimen', 'arrows', 'sequences', 'display', 'mesh', 'flake', 'hidden'].includes(kind)) return;
    if (kind === 'all') builtFor = '';
    const st = api.store.state;
    const info = api.regionInfo();
    const u = st.specimen.unit;
    const area = (v: number | null) => quantity('area', v, u);
    // those that follow a flake's annotations belong to the flake
    const shownRegions = regionsInUse(st);
    const generic = st.specimen.type === 'generic';
    const upperRegion = (x: { type: string }) => isUpperRegion(x.type, st.specimen.type);
    setCount(badge, shownRegions.length);
    hiddenCount.set(shownRegions.map((x) => x.id));
    list.hidden = shownRegions.length === 0;
    clear(list);
    const sel = api.selection.id;
    const seq = arrowColorModeOf(api.display.arrows.colorMode, st.specimen.type) === 'sequence' ? sequenceColors(st.sequences) : null;
    // the parts of the specimen first, then what lies in them
    // (the parts in their order: platform, ventral, dorsal, back)
    const rank = (x: { type: string }) => UPPER_REGION_TYPES.indexOf(x.type);
    for (const r of [...shownRegions.filter(upperRegion).sort((a, b) => rank(a) - rank(b)), ...shownRegions.filter((x) => !upperRegion(x))]) {
      const res = info?.results.find((x) => x.id === r.id);
      const scar = r.scarId ? st.scars.find((s) => s.id === r.scarId)?.label ?? null : null;
      const isSel = r.id === sel;
      const parent = res?.parent ? st.regions.find((x) => x.id === res.parent)?.label ?? null : null;
      list.append(
        h(
          'li',
          { class: `arrow-row region-row${api.isHidden(r.id) ? ' is-hidden' : ''}`, role: 'option', 'aria-selected': String(isSel), 'data-id': r.id, onclick: () => api.selection.set(r.id) },
          h('span', { class: 'chip', style: `--chip:${regionColorOf(r, st.scars, seq)}` }),
          h('span', { class: 'arrow-id mono' }, r.label),
          h('span', { class: 'arrow-meta' }, `${fieldText(typeField, r.type)}${r.type === 'retouch' && !generic ? ` · ${t('edge.layer', { n: r.retouchLayer ?? 1 })}` : ''}${scar ? ` · ${scar}` : ''}${parent ? ` · ${parent}` : ''}${res?.conflict ? ` · ${t('region.conflict')}` : ''}`),
          ...valueCells(area(res?.area ?? null)),
          rowEye(api, r.id, r.label),
        ),
      );
    }
    const r = sel ? api.store.region(sel) : undefined;
    // (built anew only for another region or type: a box being typed in stays)
    const key = r ? `${r.id}|${r.type}|${r.scarId}|${r.retouchLayer}|${r.curveId}|${st.specimen.type}|${st.scars.map((s) => s.label).join()}` : '';
    if (key !== builtFor) {
      builtFor = key;
      clear(inspector);
      noteInput = null;
      plyButton = null;
      if (r) {
        inspector.append(customField(api, typeField, 'region-type', r.type, st.specimen.type, (v) => setType(r.id, v)).el);
        if (r.type === 'scar' && !generic) {
          // the scars whose arrows start in this piece first, then the others
          const near = new Set(api.regionScarCandidates(r.id));
          const first = st.scars.filter((s) => near.has(s.id)), rest = st.scars.filter((s) => !near.has(s.id));
          const option = (s: Scar) => h('option', { value: s.id }, s.label);
          const scars = h('select', { id: 'region-scar', class: 'ctl-select' }, ...first.map(option), first.length && rest.length ? h('hr') : null, ...rest.map(option)) as HTMLSelectElement;
          scars.value = r.scarId ?? '';
          scars.addEventListener('change', () => setRegionScar(api.store, r.id, scars.value));
          inspector.append(h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'region-scar' }, t('region.scarOf')), scars));
        }
        if (r.type === 'retouch' && !generic) {
          const layers = segmented('region-layer', t('region.retouchLayer'), RETOUCH_LAYERS.map((n) => ({ value: String(n), label: String(n) })), String(r.retouchLayer ?? 1), (v) => setRegionRetouchLayer(api.store, r.id, Number(v)));
          inspector.append(layers.el);
        }
        const note = noteRow('region-note', r.note, (v) => setRegionNote(api.store, r.id, v));
        noteInput = note.input;
        inspector.append(note.el);
        // its triangles as a mesh of their own
        const id = r.id;
        plyButton = h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'region-ply', onclick: () => api.exportRegionPly(id) }, 'PLY') as HTMLButtonElement;
        // one that follows a retouch curve may lie on the wrong side of it
        inspector.append(h('div', { class: 'btn-row' }, plyButton, r.curveId && r.type === 'retouch' ? iconButton(ICONS.swap, t('region.otherSide'), () => otherRetouchSide(api.store, r.id), { id: 'region-other-side' }) : null, deleteButton('region-delete', () => deleteRegion(api.store, r.id))));
      }
    }
    if (r && noteInput) softSet(noteInput, r.note);
    // (no triangles: the seed is off the mesh, or the surface is not cut yet)
    if (r && plyButton) plyButton.disabled = !api.regionHasFaces(r.id);
    clear(totals);
    // (by the preset types: free text has no totals)
    totals.hidden = !info || shownRegions.length === 0 || generic;
    if (info && shownRegions.length && !generic) {
      // a type with one region in the list: its row says its area already
      const rows = (k: string) => shownRegions.filter((x) => x.type === k).length;
      for (const k of ['scar', 'cortex', 'joint', 'damage', 'retouch', 'flaking_surface', 'platform', 'ventral', 'dorsal', 'back'] as const) if (info.totals[k] > 0 && rows(k) !== 1) totals.append(numRow(t(`region.area.${k}`), ...area(info.totals[k]), `region-total-${k}`));
      if (info.totals.cortex > 0) totals.append(numRow(t('region.cortexRatio'), fmtQuantity('ratio', info.totals.cortexRatio), '', 'region-cortex-ratio'));
      totals.hidden = !totals.childElementCount;
    }
    facesOpen.hidden = !api.facesOpen();
    if (kind === 'all') pendingFor = '';
    refreshFill();
  };
  refresh('all');
  return { el, refresh };
}

/** Name of a face ("Front"). */
const faceName = (f: ConfigFace) => t(`figure.view.${f}`);

/** A flaking surface's faces: "F1 Front + Right". */
const surfaceText = (s: FlakingSurface) => `${s.id} ${s.faces.map(faceName).join(t('config.join'))}`;

/** One value per flaking surface: "F1 Wide · F2 Narrow". */
const perSurface = (r: ConfigurationResult, value: (s: FlakingSurface) => string) => (r.surfaces.length ? r.surfaces.map((s) => `${s.id} ${value(s)}`).join(' · ') : MISSING);

/** The bicone's flaking surfaces: "Upper", "Lower", "Upper, lower". */
const coneSurfaces = (r: BiconeResult) =>
  r.surfaces.length === 2 ? t('config.cones.both') : r.surfaces.length ? t(`config.cone.${r.surfaces[0].cone}`) : MISSING;

/**
 * The volumetric configuration, for the panel over the view: the model (box or bicone, when the
 * volume is split along a closed curve), the sketch, the traits (six for the box, two for the
 * bicone), the picked face's or cone's card; and the title bar's pill.
 */
function configurationPanel(api: AppApi): Section & { pill: HTMLElement } {
  const pill = h('span', { class: 'pill', id: 'config-frame', hidden: true }, t('config.principal'));
  const el = h('div', { class: 'config-content' });
  const body = el;
  /** Bicone was asked for and which curve it stands on cannot be told: the choice is open. */
  let choosing = false;
  const noCurve = () => !api.store.state.curves.some((c) => c.closed) && api.store.state.configuration.model !== 'bicone';
  const chooseModel = (v: ConfigModel) => {
    const st = api.store.state;
    choosing = false;
    if (v === 'box') setConfigModel(api.store, 'box');
    else if (!noCurve()) {
      const ref = biconeRefOf(st);
      if (st.configuration.model === 'bicone' || (ref && api.store.curve(ref.source.curveId)?.closed)) setConfigModel(api.store, 'bicone');
      else {
        const sole = soleEdgeCurve(st.curves);
        if (sole) api.useEdgeCurve(sole.id);
        else choosing = true;
      }
    }
    refresh('configuration');
  };
  const model = segmented('config-model', null, CONFIG_MODELS.map((v) => ({ value: v, label: t(`config.model.${v}`) })), api.store.state.configuration.model, (v) => chooseModel(v as ConfigModel));
  // not `disabled`: the reason has to show on hover in every browser
  const biconeBtn = model.el.querySelector('#config-model-bicone') as HTMLElement;
  tips.attach(biconeBtn, () => (noCurve() ? { label: t('config.needsCurve') } : null));
  const status = h('span', { class: 'pill config-status', id: 'config-status', hidden: true });
  const modelRow = h('div', { class: 'config-model-row', id: 'config-model-row' }, model.el, status);
  const edgeSelect = h('select', { class: 'ctl-select', id: 'config-edge-curve', 'aria-label': t('config.edgeCurve') }) as HTMLSelectElement;
  edgeSelect.addEventListener('change', () => {
    if (!edgeSelect.value) return;
    choosing = false;
    api.useEdgeCurve(edgeSelect.value);
    refresh('configuration');
  });
  const swap = h('button', { type: 'button', class: 'icon-btn', id: 'config-swap', 'aria-label': t('config.swap'), onclick: () => swapBicone(api.store) }, icon(ICONS.swap)) as HTMLButtonElement;
  tip(swap, t('config.swap'));
  const edgeRow = h('div', { class: 'config-edge-row', id: 'config-edge-row' }, h('label', { class: 'ctl-label', for: 'config-edge-curve' }, t('config.edgeCurve')), edgeSelect, swap);
  const sketch = h('div', { class: 'config-sketch-wrap' }, api.configSketch().canvas);
  const traits = h('dl', { class: 'num-grid config-traits', id: 'config-traits' });
  const card = h('div', { class: 'config-card', id: 'config-card' });
  body.append(modelRow, edgeRow, sketch, traits, card);
  /** A card just opened or changed face comes into view, even in a very low window. */
  let cardFor: string | null = null;
  const fit = () => {
    api.fitConfigPanel();
    const pick = card.hidden ? null : api.configFace();
    if (pick && pick !== cardFor) card.scrollIntoView({ block: 'nearest' });
    cardFor = pick;
  };
  const polarity = h('select', { class: 'ctl-select config-polarity', id: 'config-polarity', 'aria-label': t('config.polarity') }) as HTMLSelectElement;
  polarity.addEventListener('change', () => setConfigPolarity(api.store, (polarity.value || null) as Polarity | null));

  /** The picked cone: its scars, whether it was edited, its role, and the swap of upper and lower. */
  const renderConeCard = (r: BiconeResult) => {
    clear(card);
    const pick = api.configFace();
    const cone = r.cones.find((x) => x.cone === pick);
    card.hidden = !cone;
    if (!cone) return;
    const edited = api.store.state.configuration.bicone.roles[cone.side] !== undefined;
    card.dataset.face = cone.cone;
    card.append(
      h(
        'div',
        { class: 'config-card-head' },
        h('span', { class: 'config-face-name', id: 'config-face-name' }, t(`config.cone.${cone.cone}`)),
        h('span', { class: 'config-face-count mono' }, t('config.scars', { n: cone.scars })),
        h('span', { class: `pill${edited ? ' pill-set' : ''}`, id: 'config-face-state' }, t(edited ? 'config.edited' : 'config.isAuto')),
        edited ? iconButton(ICONS.rotateLeft, t('config.reset'), () => setBiconeRole(api.store, cone.side, null), { id: 'config-reset' }) : null,
      ),
      segmented(
        'config-role',
        null,
        BICONE_ROLES.map((v) => ({ value: v, label: t(`config.coneRole.${v}`) })),
        cone.role,
        (v) => setBiconeRole(api.store, cone.side, v === cone.autoRole ? null : (v as BiconeRole)),
      ).el,
    );
  };

  const renderCard = (r: ConfigurationResult) => {
    clear(card);
    const st = api.store.state;
    const c = st.configuration;
    // only once a face is picked
    const pick = api.configFace();
    const face = pick && pick !== 'upper' && pick !== 'lower' ? pick : null;
    card.hidden = !face;
    if (!face) return;
    const fr = r.faces.find((f) => f.face === face)!;
    const edited = c.roles[face] !== undefined || c.surfaceType[face] !== undefined || c.axis[face] !== undefined || Object.keys(c.joins).some((k) => k.split('|').includes(face));
    const surface = r.surfaces.find((s) => s.faces.includes(face));
    card.dataset.face = face;
    card.append(
      h(
        'div',
        { class: 'config-card-head' },
        h('span', { class: 'config-face-name', id: 'config-face-name' }, faceName(face)),
        h('span', { class: 'config-face-count mono' }, t('config.scars', { n: fr.scars })),
        h('span', { class: `pill${edited ? ' pill-set' : ''}`, id: 'config-face-state' }, t(edited ? 'config.edited' : 'config.isAuto')),
        edited ? iconButton(ICONS.rotateLeft, t('config.reset'), () => resetConfigFace(api.store, face, surface?.faces ?? [face]), { id: 'config-reset' }) : null,
      ),
      segmented(
        'config-role',
        null,
        CONFIG_ROLES.map((v) => ({ value: v, label: t(`config.role.${v}`) })),
        fr.role,
        (v) => setConfigRole(api.store, face, v === fr.autoRole ? null : (v as ConfigRole)),
      ).el,
    );
    if (!surface) return;
    // type and axis act on the whole flaking surface; an automatic "unclear" or "—" lights neither
    card.append(
      h('div', { class: 'config-card-pair' }, segmented(
        'config-type',
        null,
        (['wide', 'narrow'] as const).map((v) => ({ value: v, label: t(`config.type.${v}`) })),
        surface.type,
        (v) => setConfigSurfaceType(api.store, face, v === surface.autoType ? null : (v as 'wide' | 'narrow'), surface.faces),
      ).el, segmented(
        'config-axis',
        null,
        (['long', 'short'] as const).map((v) => ({ value: v, label: t(`config.axis.${v}`) })),
        surface.axis,
        (v) => setConfigAxis(api.store, face, v === surface.autoAxis ? null : (v as 'long' | 'short'), surface.faces),
      ).el),
    );
    const joins = r.joins.filter((x) => x.faces.includes(face));
    if (!joins.length) return;
    const joinRow = h('div', { class: 'config-card-joins' });
    card.append(joinRow);
    for (const j of joins) {
      const other = j.faces[0] === face ? j.faces[1] : j.faces[0];
      joinRow.append(checkbox(`config-join-${other}`, t('config.joined', { face: faceName(other) }), j.joined, (on) => setConfigJoin(api.store, face, other, on === j.auto ? null : on)));
    }
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'configuration', 'arrows', 'specimen', 'mesh', 'figure', 'symmetry', 'curves'].includes(kind)) return;
    const st = api.store.state;
    const bicone = st.configuration.model === 'bicone';
    pill.hidden = !!st.specimen.frame || bicone;
    model.set(st.configuration.model);
    const off = noCurve();
    biconeBtn.setAttribute('aria-disabled', String(off));
    biconeBtn.classList.toggle('is-disabled', off);
    // the curve under the bicone: always with the bicone, and while one has to be chosen for it
    const loops = edgeCurves(st.curves);
    if (bicone || off) choosing = false;
    edgeRow.hidden = !bicone && !choosing;
    const ref = biconeRefOf(st);
    const current = ref && loops.some((c) => c.id === ref.source.curveId) ? ref.source.curveId : '';
    clear(edgeSelect);
    edgeSelect.append(h('option', { value: '', hidden: true }, MISSING), ...loops.map((c) => h('option', { value: c.id }, c.label)));
    edgeSelect.value = bicone ? current : '';
    swap.hidden = !bicone || !current;
    const reason = api.configStatus();
    status.hidden = !reason;
    const reasons = { computing: 'config.computing', not_closed: 'config.notClosed', split_invalid: 'config.splitInvalid', curve_crosses: 'symmetry.reason.curve_crosses' } as const;
    status.textContent = reason ? t(reasons[reason]) : '';
    const wasHidden = sketch.hidden;
    sketch.hidden = traits.hidden = !!reason;
    // shown again: what was built while it was hidden has not been drawn (and the size may not have changed in between)
    if (wasHidden && !sketch.hidden) api.configSketch().resize();
    const found = api.configuration();
    clear(traits);
    clear(card);
    clear(polarity);
    if (bicone) {
      const b = isBicone(found) ? found : null;
      traits.append(
        textValueRow(t('config.facial'), b?.facialCharacter ? t(`config.facial.${b.facialCharacter}`) : MISSING, 'config-facial'),
        textValueRow(t('config.surfaces'), b ? coneSurfaces(b) : MISSING, 'config-surfaces'),
      );
      if (b) renderConeCard(b);
      else card.hidden = true;
      fit();
      return;
    }
    const r = found && !isBicone(found) ? found : null;
    const code = (prefix: string, v: string | null) => (v ? t(`${prefix}.${v}`) : MISSING);
    polarity.append(
      h('option', { value: '', selected: !st.configuration.polarity }, t('config.auto', { value: code('config.polarity', r?.autoPolarity ?? null) })),
      ...POLARITIES.map((p) => h('option', { value: p, selected: st.configuration.polarity === p }, t(`config.polarity.${p}`))),
    );
    polarity.disabled = !r?.surfaces.length;
    traits.append(
      textValueRow(t('config.facial'), code('config.facial', r?.facialCharacter ?? null), 'config-facial'),
      textValueRow(t('config.surfaces'), r?.surfaces.length ? r.surfaces.map(surfaceText).join(' · ') : MISSING, 'config-surfaces'),
      textValueRow(t('config.surfaceRelation'), code('config.relation', r?.flakingSurfaceRelation ?? null), 'config-surface-relation'),
      textValueRow(t('config.platformRelation'), code('config.relation', r?.platformRelation ?? null), 'config-platform-relation'),
      h('div', { class: 'num-row' }, h('dt', { class: 'config-wide' }, t('config.polarity')), h('dd', { class: 'text config-wide', id: 'config-polarity-cell' }, polarity)),
      textValueRow(t('config.surfaceType'), r ? perSurface(r, (s) => t(`config.type.${s.type}`)) : MISSING, 'config-type-value'),
      textValueRow(t('config.axis'), r ? perSurface(r, (s) => t(`config.axis.${s.axis}`)) : MISSING, 'config-axis-value'),
    );
    if (r) renderCard(r);
    else card.hidden = true;
    fit();
  };
  refresh('all');
  return { el, refresh, pill };
}

function relationsSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('relations', t('sec.relations'), badge);
  const checks = h('button', { type: 'button', class: 'btn btn-quiet btn-sm problem-toggle mono', id: 'relation-problems', onclick: () => api.setProblems(!api.problemsOpen) }) as HTMLButtonElement;
  const problems = h('ol', { class: 'problem-list', id: 'relation-problem-list' });
  const list = h('ol', { class: 'arrow-list', id: 'relation-list', role: 'listbox', 'aria-label': t('sec.relations') });
  const inspector = h('div', { class: 'inspector', id: 'relation-inspector' });
  const addSeq = plusButton(t('sequence.add'), () => api.selection.set(addSequence(api.store).id), 'sequence-add');
  const seqList = h('ol', { class: 'arrow-list num-list', id: 'sequence-list', role: 'listbox', 'aria-label': t('sequence.title') });
  const seqInspector = h('div', { class: 'inspector', id: 'sequence-inspector' });
  const checksRow = h('div', { class: 'checks-row' }, h('span', { class: 'ctl-label' }, t('relation.checks')), checks);
  // the relation tool: bordering scars with nothing recorded yet
  const unjudgedText = h('span', { class: 'ctl-label', id: 'relation-unjudged-count' });
  const unjudged = h(
    'div',
    { class: 'checks-row', id: 'relation-unjudged', hidden: true },
    unjudgedText,
    iconButton(ICONS.next, t('relation.nextPair'), () => api.nextUnjudgedPair(), { id: 'relation-next-pair' }),
  );
  body.append(
    checksRow,
    problems,
    unjudged,
    list,
    inspector,
    h('span', { class: 'ctl-label sub-label' }, t('sequence.title')),
    seqList,
    addSeq,
    seqInspector,
  );

  const scarLabel = (id: string) => api.store.scar(id)?.label ?? '?';
  const seqLabel = (id: string) => api.store.sequence(id)?.label ?? '?';
  const relationText = (r: { a: string; b: string; kind: string }) =>
    r.kind === 'a_cuts_b' ? t('relation.cuts', { a: scarLabel(r.a), b: scarLabel(r.b) }) : t('relation.pairUnknown', { a: scarLabel(r.a), b: scarLabel(r.b) });
  const problemText = (p: RelationProblem): string => {
    switch (p.kind) {
      case 'cycle':
        return t('relation.problem.cycle', { list: p.scars.map(scarLabel).join(' · ') });
      case 'sequence':
        return t('relation.problem.sequence', { a: scarLabel(p.scars[0]), b: scarLabel(p.scars[1]), qa: seqLabel(p.sequences[0]), qb: seqLabel(p.sequences[1]) });
      case 'order':
        return t('relation.problem.order', { a: scarLabel(p.scars[0]), b: scarLabel(p.scars[1]), q: seqLabel(p.sequence) });
      default:
        return t('relation.problem.unassigned', { list: p.scars.map(scarLabel).join(' · ') });
    }
  };

  let seqBuiltFor: string | null = null;
  let seqLabelInput: HTMLInputElement | null = null;

  /** Why `later` comes after `earlier`: the relations leading from one to the other ("S3 cuts S5 · S5 cuts S2"). */
  const why = (s: Stratigraphy, later: string, earlier: string) =>
    (s.chain(later, earlier) ?? []).map((e) => t('relation.cuts', { a: scarLabel(e.later), b: scarLabel(e.earlier) })).join(' · ');
  /** Why sequence `p` comes before `q` (a member of q is later than one of p). */
  const whySeq = (s: Stratigraphy, p: readonly string[], q: readonly string[]) => {
    for (const x of q) for (const y of p) if (s.later(x, y)) return why(s, x, y);
    return '';
  };
  /** A move button; a move the relations rule out is disabled and says why. */
  const moveButton = (attrs: Record<string, unknown>, label: string, reason: string, content: Node[], blocked: boolean) =>
    h('button', { type: 'button', ...attrs, title: reason ? `${label} · ${reason}` : label, 'aria-label': label, disabled: blocked }, ...content);

  const renderSequence = () => {
    const st = api.store.state;
    const sel = api.selection.id;
    const q = sel ? api.store.sequence(sel) : undefined;
    if (!q) {
      clear(seqInspector);
      seqBuiltFor = null;
      seqLabelInput = null;
      return;
    }
    if (seqBuiltFor !== q.id || !seqLabelInput) {
      clear(seqInspector);
      const row = textRow('sequence-label', t('sequence.label'), q.label, (v) => updateSequence(api.store, q.id, { label: v }), { mono: true });
      seqLabelInput = row.input as HTMLInputElement;
      seqInspector.append(row.el, h('div', { class: 'seq-body' }));
      seqBuiltFor = q.id;
    }
    softSet(seqLabelInput, q.label);
    const holder = seqInspector.querySelector('.seq-body') as HTMLElement;
    clear(holder);
    const i = st.sequences.indexOf(q);
    const colors = sequenceColors(st.sequences);
    const { scarIds, edges } = relationInputs(st);
    const s = stratigraphy(scarIds, edges);
    const ids = q.scarIds;
    const members = h('ol', { class: 'arrow-list', id: 'sequence-members' });
    ids.forEach((id, k) => {
      // between two rows: solid where the relations put them in this order, dashed where only the hand did
      if (q.ordered && k > 0) {
        const held = s.before(ids[k - 1], id);
        members.append(h('li', { class: `member-link ${held ? 'is-held' : 'is-manual'}`, 'aria-hidden': 'true' }));
      }
      const upReason = k > 0 && s.before(ids[k - 1], id) ? why(s, id, ids[k - 1]) : '';
      const downReason = k < ids.length - 1 && s.before(id, ids[k + 1]) ? why(s, ids[k + 1], id) : '';
      const tools = q.ordered
        ? [
            moveButton({ class: 'icon-btn', 'data-act': 'up', onclick: (e: Event) => (e.stopPropagation(), moveInSequence(api.store, id, -1)) }, t('sequence.earlier'), upReason, [icon(ICONS.up)], k === 0 || !!upReason),
            moveButton({ class: 'icon-btn', 'data-act': 'down', onclick: (e: Event) => (e.stopPropagation(), moveInSequence(api.store, id, 1)) }, t('sequence.later'), downReason, [icon(ICONS.down)], k === ids.length - 1 || !!downReason),
          ]
        : [];
      members.append(
        h(
          'li',
          { class: 'arrow-row member-row', 'data-id': id, onclick: () => api.selection.set(id) },
          h('span', { class: 'chip', style: `--chip:${colors.get(id)}` }),
          h('span', { class: 'arrow-id mono' }, scarLabel(id)),
          h('span', { class: 'member-tools' }, ...tools, h('button', { type: 'button', class: 'icon-btn', 'data-act': 'remove', title: t('sequence.remove'), 'aria-label': t('sequence.remove'), onclick: (e: Event) => (e.stopPropagation(), setScarSequence(api.store, id, null)) }, icon(ICONS.close))),
        ),
      );
    });
    members.hidden = ids.length === 0;
    const prev = st.sequences[i - 1], next = st.sequences[i + 1];
    const earlierReason = prev && s.sequenceBefore(prev.scarIds, ids) ? whySeq(s, prev.scarIds, ids) : '';
    const laterReason = next && s.sequenceBefore(ids, next.scarIds) ? whySeq(s, ids, next.scarIds) : '';
    holder.append(
      checkbox('sequence-ordered', t('sequence.ordered'), q.ordered, (on) => updateSequence(api.store, q.id, { ordered: on })),
      members,
      h(
        'div',
        { class: 'btn-row' },
        moveButton({ class: 'icon-btn', id: 'sequence-earlier', onclick: () => moveSequence(api.store, q.id, -1) }, t('sequence.earlier'), earlierReason, [icon(ICONS.up)], !prev || !!earlierReason),
        moveButton({ class: 'icon-btn', id: 'sequence-later', onclick: () => moveSequence(api.store, q.id, 1) }, t('sequence.later'), laterReason, [icon(ICONS.down)], !next || !!laterReason),
        deleteButton('sequence-delete', () => deleteSequence(api.store, q.id)),
      ),
    );
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'relations', 'sequences', 'arrows', 'selection', 'display', 'mesh'].includes(kind)) return;
    const st = api.store.state;
    const sel = api.selection.id;
    setCount(badge, st.relations.length);
    // nothing to check or draw before something is recorded
    checksRow.hidden = !st.relations.length && !st.sequences.length;
    // checks
    const found = relationProblems(api.relationChecks());
    checks.textContent = found.length ? `⚠ ${found.length}` : '✓';
    checks.classList.toggle('is-warn', found.length > 0);
    checks.disabled = found.length === 0;
    checks.setAttribute('aria-expanded', String(api.problemsOpen && found.length > 0));
    clear(problems);
    problems.hidden = !api.problemsOpen || !found.length;
    const focus = api.problemFocus();
    found.forEach((p, i) =>
      problems.append(h('li', { class: `problem-item${focus === i ? ' is-focused' : ''}`, 'data-kind': p.kind, onclick: () => api.setProblems(true, focus === i ? null : i) }, problemText(p))),
    );
    // bordering scars not judged yet (while the relation tool is in use)
    const pairs = api.toolId() === 'relation' ? api.unjudgedPairs() : 0;
    unjudged.hidden = pairs === 0;
    unjudgedText.textContent = t('relation.unjudged', { n: pairs });
    // relations
    clear(list);
    list.hidden = st.relations.length === 0;
    for (const r of st.relations)
      list.append(h('li', { class: 'arrow-row relation-row', role: 'option', 'aria-selected': String(r.id === sel), 'data-id': r.id, onclick: () => api.selection.set(r.id) }, h('span', { class: 'arrow-meta' }, relationText(r))));
    clear(inspector);
    const r = sel ? api.store.relation(sel) : undefined;
    if (r) {
      const A = scarLabel(r.a), B = scarLabel(r.b);
      const value = r.kind === 'indeterminate' ? 'ind' : 'ab';
      const kind = segmented('relation-kind', null, [
        { value: 'ab', label: t('relation.cuts', { a: A, b: B }) },
        { value: 'ba', label: t('relation.cuts', { a: B, b: A }) },
        { value: 'ind', label: t('relation.indeterminate') },
      ], value, (v) => {
        if (v === 'ab') setRelation(api.store, r.a, r.b, 'a_cuts_b');
        else if (v === 'ba') setRelation(api.store, r.b, r.a, 'a_cuts_b');
        else setRelation(api.store, r.a, r.b, 'indeterminate');
      });
      inspector.append(kind.el, h('div', { class: 'btn-row' }, deleteButton('relation-delete', () => deleteRelation(api.store, r.id))));
    }
    // sequences
    clear(seqList);
    seqList.hidden = st.sequences.length === 0;
    st.sequences.forEach((q, i) =>
      seqList.append(
        h(
          'li',
          { class: 'arrow-row sequence-row', role: 'option', 'aria-selected': String(q.id === sel), 'data-id': q.id, onclick: () => api.selection.set(q.id) },
          h('span', { class: 'chip', style: `--chip:${sequenceSwatch(i)}` }),
          h('span', { class: 'arrow-id mono' }, q.label),
          h('span', { class: 'arrow-meta' }, q.scarIds.map(scarLabel).join(q.ordered ? ' → ' : ' · ')),
          ...valueCells([fmtCount(q.scarIds.length), '']),
        ),
      ),
    );
    renderSequence();
  };
  refresh('all');
  // the scars' relations and sequences: not on a generic specimen
  const ofType = (type: SpecimenType) => type !== 'generic';
  return { el, refresh, visible: () => ofType(api.store.state.specimen.type), ofType };
}

function landmarksSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('landmarks', t('sec.landmarks'), badge);
  const names = h('div', { class: 'checks-row', id: 'landmark-names' });
  const list = h('ol', { class: 'arrow-list', id: 'landmark-list', role: 'listbox', 'aria-label': t('sec.landmarks') });
  const inspector = h('div', { class: 'inspector', id: 'landmark-inspector' });
  const addSet = plusButton(t('semi.add'), () => {
    const st = api.store.state;
    const sel = api.selection.id;
    const curve = (sel && api.store.curve(sel)) || st.curves[0];
    if (curve) api.selection.set(addSemilandmarkSet(api.store, curve.id).id);
  }, 'semilandmark-add');
  const setList = h('ol', { class: 'arrow-list num-list', id: 'semilandmark-list', role: 'listbox', 'aria-label': t('semi.title') });
  const setInspector = h('div', { class: 'inspector', id: 'semilandmark-inspector' });
  const setHidden = hiddenPill(api, 'semilandmark-list-hidden');
  const setHead = h('div', { class: 'sub-head' }, h('span', { class: 'ctl-label sub-label' }, t('semi.title')), setHidden.el);
  body.append(names, list, inspector, setHead, setList, addSet, setInspector);
  const fixedHidden = titlePill(api, el, 'landmark-list-hidden');
  setList.classList.add('has-eyes');

  let dragId: string | null = null;
  let builtFor: string | null = null;
  let nameInput: HTMLInputElement | null = null;
  let noteInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let setBuiltFor: string | null = null;
  let countInput: HTMLInputElement | null = null;

  const select = (id: string, label: string, options: Array<[string, string]>, value: string, onChange: (v: string) => void) => {
    const sel = h('select', { id, class: 'ctl-select' }, ...options.map(([v, l]) => h('option', { value: v }, l))) as HTMLSelectElement;
    sel.value = value;
    sel.addEventListener('change', () => onChange(sel.value));
    return h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: id }, label), sel);
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'landmarks', 'curves', 'selection', 'mesh', 'specimen', 'flake', 'hidden'].includes(kind)) return;
    const st = api.store.state;
    const sel = api.selection.id;
    const table = api.landmarkTable();
    const fixed = shownLandmarks(st);
    setCount(badge, fixed.length);
    fixedHidden.set(fixed.map((l) => l.id));
    setHidden.set(st.semilandmarks.map((q) => q.id));
    const sides = platformSides(st.flake.axis?.matrix, fixed);
    /** What the list calls a landmark: those of the flake's own by what they are. */
    const nameOf = (l: (typeof fixed)[number]) => (l.code === 'pop' ? t('landmark.pop') : l.code !== 'platform_end' ? l.name : landmarkName(l, sides) === 'platform_left' ? t('landmark.platformLeft') : landmarkName(l, sides) === 'platform_right' ? t('landmark.platformRight') : t('landmark.platformEnd'));

    // names carried over from the last specimen
    clear(names);
    const queue = api.nameQueue();
    if (queue) {
      names.append(
        h('span', { class: 'ctl-label' }, t('landmark.next')),
        h('span', { class: 'mono landmark-next', id: 'landmark-next-name' }, queue.next ?? '–'),
        h('span', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'landmark-skip-name', disabled: !queue.next, onclick: () => api.skipName() }, t('landmark.skip')),
          h('button', { type: 'button', class: 'icon-btn', id: 'landmark-stop-names', title: t('landmark.stopNames'), 'aria-label': t('landmark.stopNames'), onclick: () => api.stopNames() }, icon(ICONS.close))),
      );
    } else if (api.previousNames().length) {
      names.append(h('button', { type: 'button', class: 'btn btn-sm', id: 'landmark-reuse-names', onclick: () => api.reuseNames() }, t('landmark.reuseNames')));
    }
    names.hidden = !names.childElementCount;

    // fixed landmarks, in export order (drag to reorder)
    clear(list);
    list.hidden = fixed.length === 0;
    fixed.forEach((l, shown) => {
      // the position in the whole list (the export order): what a move goes by
      const i = st.landmarks.indexOf(l);
      const li = h(
        'li',
        { class: `arrow-row landmark-row${api.isHidden(l.id) ? ' is-hidden' : ''}`, role: 'option', 'aria-selected': String(l.id === sel), 'data-id': l.id, draggable: 'true', onclick: () => api.selection.set(l.id) },
        h('span', { class: 'chip chip-dot', style: `--chip:${l.id === sel ? LANDMARK_COLORS.selected : LANDMARK_COLORS.fixed}` }),
        h('span', { class: 'arrow-id mono' }, String(shown + 1)),
        h('span', { class: 'arrow-meta' }, nameOf(l)),
        l.code === 'pop' ? h('span', { class: 'landmark-lock', id: 'landmark-pop-lock', title: t('landmark.locked'), 'aria-label': t('landmark.locked') }, icon(ICONS.lock)) : h('span', { class: 'landmark-lock' }),
        rowEye(api, l.id, nameOf(l)),
      );
      li.addEventListener('dragstart', (e) => {
        dragId = l.id;
        e.dataTransfer?.setData('text/plain', l.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      li.addEventListener('dragover', (e) => {
        if (!dragId) return;
        e.preventDefault();
        li.classList.add('is-drop');
      });
      li.addEventListener('dragleave', () => li.classList.remove('is-drop'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('is-drop');
        const id = dragId;
        dragId = null;
        if (id && id !== l.id) reorderLandmark(api.store, id, i);
      });
      li.addEventListener('dragend', () => (dragId = null));
      list.append(li);
    });

    const l = sel ? api.store.landmark(sel) : undefined;
    if (!l) {
      clear(inspector);
      builtFor = null;
      nameInput = null;
      noteInput = null;
    } else {
      if (builtFor !== l.id || !nameInput) {
        clear(inspector);
        const row = textRow('landmark-name', t('landmark.name'), nameOf(l), (v) => renameLandmark(api.store, l.id, v));
        nameInput = row.input as HTMLInputElement;
        // a landmark of the flake's own is named by what it is
        nameInput.disabled = !!l.code;
        const note = noteRow('landmark-note', l.note, (v) => setLandmarkNote(api.store, l.id, v));
        noteInput = note.input;
        inspector.append(row.el, note.el, h('div', { class: 'landmark-body' }));
        builtFor = l.id;
      }
      softSet(nameInput, nameOf(l));
      if (noteInput) softSet(noteInput, l.note);
      const holder = inspector.querySelector('.landmark-body') as HTMLElement;
      clear(holder);
      const i = st.landmarks.indexOf(l);
      holder.append(
        h('dl', { class: 'coord-grid', id: 'landmark-coords' }, ...coordRow('x, y, z', coords(l.point), quantityUnit('coord', st.specimen.unit))),
        h(
          'div',
          { class: 'btn-row' },
          iconButton(ICONS.up, t('landmark.up'), () => reorderLandmark(api.store, l.id, i - 1), { id: 'landmark-up', disabled: i === 0 }),
          iconButton(ICONS.down, t('landmark.down'), () => reorderLandmark(api.store, l.id, i + 1), { id: 'landmark-down', disabled: i === st.landmarks.length - 1 }),
          // what follows the curves stays; one moved by hand can go back to them
          l.code === 'pop' || l.auto ? null : l.code === 'platform_end' ? iconButton(ICONS.undo, t('landmark.resetEnd'), () => deleteLandmark(api.store, l.id), { id: 'landmark-end-reset' }) : deleteButton('landmark-delete', () => deleteLandmark(api.store, l.id)),
        ),
      );
    }

    // curve semilandmarks
    addSet.disabled = !api.hasMesh() || st.curves.length === 0;
    // semilandmarks need a curve
    setHead.hidden = addSet.hidden = !st.curves.length && !st.semilandmarks.length;
    clear(setList);
    setList.hidden = st.semilandmarks.length === 0;
    for (const q of st.semilandmarks) {
      const res = table.sets.find((x) => x.id === q.id);
      const curve = api.store.curve(q.curveId);
      setList.append(
        h(
          'li',
          { class: `arrow-row semilandmark-row${api.isHidden(q.id) ? ' is-hidden' : ''}`, role: 'option', 'aria-selected': String(q.id === sel), 'data-id': q.id, onclick: () => api.selection.set(q.id) },
          h('span', { class: 'chip chip-dot', style: `--chip:${q.id === sel ? LANDMARK_COLORS.selected : LANDMARK_COLORS.semi}` }),
          h('span', { class: 'arrow-id mono' }, q.label),
          h('span', { class: 'arrow-meta' }, curve?.label ?? MISSING),
          ...valueCells([res?.valid ? fmtCount(q.count) : MISSING, '']),
          rowEye(api, q.id, q.label),
        ),
      );
    }
    const q = sel ? api.store.semilandmarkSet(sel) : undefined;
    if (!q) {
      clear(setInspector);
      setBuiltFor = null;
      countInput = null;
      return;
    }
    if (setBuiltFor !== q.id || !countInput) {
      clear(setInspector);
      countInput = h('input', { id: 'semilandmark-count', class: 'ctl-text mono', type: 'number', min: 1, max: 500, step: 1 }) as HTMLInputElement;
      const input = countInput;
      input.addEventListener('input', () => {
        const n = Number(input.value);
        if (Number.isInteger(n) && n >= 1 && n <= 500) updateSemilandmarkSet(api.store, q.id, { count: n });
      });
      setInspector.append(h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'semilandmark-count' }, t('semi.count')), input), h('div', { class: 'semi-body' }));
      setBuiltFor = q.id;
    }
    softSet(countInput, String(q.count));
    const holder = setInspector.querySelector('.semi-body') as HTMLElement;
    clear(holder);
    const lms: Array<[string, string]> = [['', t('semi.none')], ...fixed.map((x, i): [string, string] => [x.id, `${i + 1} · ${nameOf(x)}`])];
    holder.append(
      select('semilandmark-curve', t('semi.curve'), st.curves.map((c): [string, string] => [c.id, c.label]), q.curveId, (v) => updateSemilandmarkSet(api.store, q.id, { curveId: v })),
      h(
        'div',
        { class: 'ctl-grid' },
        select('semilandmark-start', t('semi.start'), lms, q.startLandmarkId ?? '', (v) => updateSemilandmarkSet(api.store, q.id, { startLandmarkId: v || null })),
        select('semilandmark-end', t('semi.end'), lms, q.endLandmarkId ?? '', (v) => updateSemilandmarkSet(api.store, q.id, { endLandmarkId: v || null })),
      ),
      h('div', { class: 'btn-row' }, deleteButton('semilandmark-delete', () => deleteSemilandmarkSet(api.store, q.id))),
    );
  };
  refresh('all');
  return { el, refresh };
}

/** Which points a specimen has for geometric morphometrics: what each item asks for, the total, and what the open specimen lacks. A flake by its items, a core or a generic specimen by lists of their own; surfaces by the grid or the template. */
function gmSection(api: AppApi): Section {
  const total = h('span', { class: 'badge mono', id: 'gm-total-badge' }, '0');
  const { el, body } = section('gm', t('sec.gm'), total);
  const incomplete = h('span', { class: 'pill pill-warn', id: 'gm-incomplete', hidden: true }, t('gm.incomplete'));
  const toCheck = h('span', { class: 'pill pill-warn', id: 'gm-flagged', hidden: true });
  const missing = h('ul', { class: 'gm-missing', id: 'gm-missing' });
  const numberBox = (id: string, value: number, least: number, set: (n: number) => void) => {
    const input = h('input', { id, class: 'ctl-text mono gm-number', type: 'number', min: least, max: 500, step: 1 }) as HTMLInputElement;
    input.value = String(value);
    input.addEventListener('change', () => {
      const n = Number(input.value);
      if (Number.isInteger(n) && n >= least && n <= 500) set(n);
      else input.value = String(value);
    });
    return input;
  };
  const counts = h('dl', { class: 'num-grid', id: 'gm-summary' });
  const items = h('div', { class: 'gm-items' });
  const lists = h('div', { class: 'gm-items' });
  const methodBox = h('div', {});
  const templateBox = h('div', { class: 'gm-template' });
  const show = checkbox('gm-show-surface', t('gm.showSurface'), api.display.gmSurface, (on) => api.setDisplay((d) => (d.gmSurface = on), 'gm'));
  body.append(incomplete, toCheck, missing, methodBox, items, lists, templateBox, show, counts);
  let builtFor = '';
  const set = (change: Partial<GmConfig>) => setGmConfig(api.store, change);

  /** A choice among what the folder holds, and what the row has now, even if nothing holds it any more. */
  const pick = (id: string, label: string, values: readonly string[], value: string, text: (v: string) => string, onChange: (v: string) => void) => {
    const options = [...new Set(['', ...values, value])];
    const select = h('select', { id, class: 'ctl-select gm-pick', 'aria-label': label }, ...options.map((v) => h('option', { value: v }, v ? text(v) : t('gm.none')))) as HTMLSelectElement;
    select.value = value;
    select.addEventListener('change', () => onChange(select.value));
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
  const curveLabel = (v: string) => fieldText(CURVE_FIELDS[0], v);
  const regionLabel = (v: string) => fieldText(REGION_FIELDS[0], v);
  const buildPatches = (c: GmConfig, regions: readonly string[]) => {
    lists.append(h('span', { class: 'ctl-label sub-label' }, t('gm.patches')));
    c.patches.forEach((p, i) => {
      const update = (change: Partial<GmConfig['patches'][number]>) => set({ patches: c.patches.map((x, k) => (k === i ? { ...x, ...change } : x)) });
      const box = h('input', { id: `gm-patch-${i}-count`, class: 'ctl-text mono gm-number', type: 'number', min: GM_TEMPLATE_PARAMETERS.PATCH_MIN, max: GM_TEMPLATE_PARAMETERS.PATCH_MAX, step: 1, 'aria-label': t('gm.points') }) as HTMLInputElement;
      box.value = String(p.count);
      box.addEventListener('change', () => {
        const n = Number(box.value);
        if (Number.isInteger(n) && n >= GM_TEMPLATE_PARAMETERS.PATCH_MIN && n <= GM_TEMPLATE_PARAMETERS.PATCH_MAX) update({ count: n });
        else box.value = String(p.count);
      });
      lists.append(h('div', { class: 'gm-row', id: `gm-patch-${i}` }, pick(`gm-patch-${i}-type`, t('gm.patches'), regions, p.regionType, regionLabel, (v) => update({ regionType: v })), box, rowTools(`gm-patch-${i}`, c.patches, i, (next) => set({ patches: next }))));
    });
    lists.append(plusButton(t('gm.add'), () => set({ patches: [...c.patches, { regionType: regions.find((v) => !c.patches.some((p) => p.regionType === v)) ?? '', count: GM_TEMPLATE_PARAMETERS.PATCH_DEFAULT }] }), 'gm-add-patch'));
  };
  const buildLists = (c: GmConfig, found: ReturnType<AppApi['gmCandidates']>) => {
    lists.append(h('span', { class: 'ctl-label sub-label' }, t('gm.lists')));
    c.landmarks.forEach((l, i) => {
      lists.append(h('div', { class: 'gm-row', id: `gm-landmark-${i}` }, pick(`gm-landmark-${i}-name`, t('gm.lists'), found.landmarks, l.name, (v) => v, (v) => set({ landmarks: c.landmarks.map((x, k) => (k === i ? { name: v } : x)) })), rowTools(`gm-landmark-${i}`, c.landmarks, i, (next) => set({ landmarks: next }))));
    });
    lists.append(plusButton(t('gm.add'), () => set({ landmarks: [...c.landmarks, { name: found.landmarks.find((v) => !c.landmarks.some((l) => l.name === v)) ?? '' }] }), 'gm-add-landmark'));
    lists.append(h('span', { class: 'ctl-label sub-label' }, t('gm.curves')));
    c.curves.forEach((q, i) => {
      const update = (next: GmConfig['curves'][number]) => set({ curves: c.curves.map((x, k) => (k === i ? next : x)) });
      const box = numberBox(`gm-curve-${i}-count`, q.count, q.closed ? 3 : 2, (count) => update({ ...q, count }));
      const closed = checkbox(`gm-curve-${i}-closed`, t('gm.closedCurve'), !!q.closed, (on) => update(on ? { curveType: q.curveType, count: Math.max(3, q.count), closed: true, start: q.start, via: q.closed ? q.via : q.end } : { curveType: q.curveType, count: q.count, start: q.start, end: q.closed ? q.via : q.end }));
      const start = pick(`gm-curve-${i}-start`, t('gm.start'), found.landmarks, q.start, (v) => v, (v) => update({ ...q, start: v }));
      const other = q.closed
        ? pick(`gm-curve-${i}-via`, t('gm.via'), found.landmarks, q.via, (v) => v, (v) => update({ ...q, via: v }))
        : pick(`gm-curve-${i}-end`, t('gm.end'), found.landmarks, q.end, (v) => v, (v) => update({ ...q, end: v }));
      lists.append(
        h(
          'div',
          { class: 'gm-curve', id: `gm-curve-${i}` },
          h('div', { class: 'gm-row' }, pick(`gm-curve-${i}-type`, t('gm.curves'), found.curves, q.curveType, curveLabel, (v) => update({ ...q, curveType: v })), box, rowTools(`gm-curve-${i}`, c.curves, i, (next) => set({ curves: next }))),
          h('div', { class: 'gm-row' }, closed, h('span', { class: 'gm-ends' }, h('span', { class: 'ctl-label' }, t('gm.start')), start, h('span', { class: 'ctl-label' }, t(q.closed ? 'gm.via' : 'gm.end')), other)),
        ),
      );
    });
    lists.append(plusButton(t('gm.add'), () => set({ curves: [...c.curves, { curveType: found.curves.find((v) => !c.curves.some((q) => q.curveType === v)) ?? '', count: 20, start: found.landmarks[0] ?? '', end: found.landmarks[1] ?? '' }] }), 'gm-add-curve'));
    buildPatches(c, found.regions);
  };
  const build = (c: GmConfig) => {
    clear(items);
    clear(lists);
    clear(methodBox);
    const type = api.store.state.specimen.type;
    const found = api.gmCandidates();
    if (type !== 'flake') {
      buildLists(c, found);
      return;
    }
    const byTemplate = c.surfaceMethod === 'template';
    methodBox.append(segmented('gm-method', t('gm.method'), [{ value: 'grid', label: t('gm.method.grid') }, { value: 'template', label: t('gm.method.template') }], c.surfaceMethod, (v) => {
      const method = v as GmConfig['surfaceMethod'];
      set(method === 'template' && !c.patches.length ? { surfaceMethod: method, patches: FLAKE_TEMPLATE_PATCHES() } : { surfaceMethod: method });
    }).el);
    const count = (id: string, n: number) => h('span', { class: 'mono gm-count', id: `gm-count-${id}` }, fmtCount(n));
    const n = gmCounts(c);
    const fixed = (key: GmAnchor, label: string) => checkbox(`gm-fixed-${key}`, label, c.fixed[key], (on) => set({ fixed: { ...c.fixed, [key]: on } }));
    const curve = (key: 'edge' | 'platformOutline', label: string) => {
      const item = c[key];
      return h(
        'div',
        { class: 'gm-item' },
        checkbox(`gm-${key}-on`, label, item.on, (on) => set({ [key]: { ...item, on } })),
        h('span', { class: 'gm-sizes' }, numberBox(`gm-${key}-points`, item.points, 2, (points) => set({ [key]: { ...item, points } }))),
        count(key, n[key]),
      );
    };
    const grid = (key: 'ventral' | 'dorsal' | 'platform') => {
      const item = c[key];
      return h(
        'div',
        { class: 'gm-item' },
        checkbox(`gm-${key}-on`, t(`gm.${key}`), item.on, (on) => set({ [key]: { ...item, on } })),
        h(
          'span',
          { class: 'gm-sizes' },
          numberBox(`gm-${key}-rows`, item.rows, 1, (rows) => set({ [key]: { ...item, rows } })),
          '×',
          numberBox(`gm-${key}-cols`, item.cols, 1, (cols) => set({ [key]: { ...item, cols } })),
        ),
        count(key, n[key]),
      );
    };
    items.append(
      h('span', { class: 'ctl-label sub-label' }, t('gm.fixed')),
      h('div', { class: 'checks-row checks-wrap' }, fixed('pop', t('landmark.pop')), fixed('platform_left', t('landmark.platformLeft')), fixed('platform_right', t('landmark.platformRight'))),
      h('span', { class: 'ctl-label sub-label' }, t('gm.curves')),
      curve('edge', t('gm.edge')),
      curve('platformOutline', t('gm.platformOutline')),
      ...(byTemplate
        ? []
        : [
            h('span', { class: 'ctl-label sub-label' }, `${t('gm.surfaces')} (${t('gm.rows')} × ${t('gm.cols')})`),
            grid('ventral'),
            grid('dorsal'),
            grid('platform'),
          ]),
    );
    if (byTemplate) buildPatches(c, [...new Set(['ventral', 'dorsal', 'platform', ...found.regions])]);
  };
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'landmarks', 'curves', 'regions', 'mesh', 'specimen', 'flake'].includes(kind)) return;
    const st = api.store.state;
    const c = st.gm;
    const flake = st.specimen.type === 'flake';
    const byTemplate = usesTemplate(c, st.specimen.type);
    // (built anew only when the configuration or what it can choose from changes: a box being typed in stays)
    const key = JSON.stringify([st.specimen.type, gmConfigSummary(c), flake && !byTemplate ? null : api.gmCandidates()]);
    if (key !== builtFor) {
      builtFor = key;
      build(c);
    }
    const r = api.gmResult();
    // the user's own landmarks and sets go along
    const own = st.landmarks.filter((l) => !l.code).length + api.landmarkTable().rows.filter((x) => x.kind === 'curve').length;
    const n = r && (r.complete || r.method === 'template') ? r.rows.length : flake ? gmTotal(c, st.landmarks.every((l) => l.code !== 'platform_end'), own) : gmListTotal(c);
    setCount(total, n);
    clear(counts);
    counts.append(numRow(t('gm.total'), fmtCount(n), '', 'gm-total'));
    tip(counts, t('gm.totalWhy'));
    // what lacks: by name, where it goes with a thing of the specimen's
    const named = r?.details ?? [];
    const lacks = r ? r.missing : gmMissingInputs(st);
    const notes = [...named.map((d) => ({ code: d.code as string, text: t(`gm.missing.${d.code}`, { name: d.name }) })), ...lacks.filter((m) => !named.some((d) => d.code === m)).map((m) => ({ code: m as string, text: t(`gm.missing.${m}`, { name: '' }) }))];
    incomplete.hidden = lacks.length === 0;
    clear(missing);
    missing.hidden = lacks.length === 0;
    for (const m of notes) missing.append(h('li', { 'data-code': m.code }, m.text));
    const flagged = r?.flagged?.length ?? 0;
    toCheck.hidden = !flagged;
    toCheck.textContent = flagged ? t('gm.flagged', { n: flagged }) : '';
    // the template: where it stands, and laying it
    clear(templateBox);
    templateBox.hidden = !byTemplate;
    (show as HTMLElement).hidden = !byTemplate;
    (show.querySelector('input') as HTMLInputElement).checked = api.display.gmSurface;
    if (byTemplate) {
      const info = api.gmTemplateInfo();
      if (info) templateBox.append(h('div', { class: 'mono gm-template-name', id: 'gm-template-name' }, t('gm.template.of', { file: info.file, seed: info.seed })));
      if (info?.changed) templateBox.append(h('span', { class: 'pill pill-warn', id: 'gm-template-changed' }, t('gm.template.changed')));
      const busy = api.gmLayingNow() || !api.hasMesh() || !c.patches.length;
      templateBox.append(
        h(
          'div',
          { class: 'btn-row' },
          info?.isThis
            ? h('button', { type: 'button', class: 'btn btn-sm', id: 'gm-template-relay', disabled: busy, onclick: () => void api.layGmTemplate() }, t('gm.template.relay'))
            : h('button', { type: 'button', class: 'btn btn-sm', id: 'gm-template-set', disabled: busy, onclick: () => void api.layGmTemplate() }, t('gm.template.set')),
        ),
      );
    }
  };
  refresh('all');
  // a core or a generic specimen has it too: its lists start empty
  return { el, refresh, visible: () => true };
}

// ---------------------------------------------------------------- symmetry

const FRAME_AXES = ['x', 'y', 'z'] as const;

/** A source as the list says it: "P1", "C3", "Technological X", "Specimen Y" (a plane or curve that is gone: "?"). */
function symmetrySourceText(api: AppApi, s: SymmetryRef): string {
  const src = s.source;
  if (src.kind === 'plane') return api.store.plane(src.planeId)?.label ?? '?';
  if (src.kind === 'curve') return api.store.curve(src.curveId)?.label ?? '?';
  return t(`symmetry.frame.${src.frame}`, { axis: src.axis.toUpperCase() });
}

/** The sources a reference can have, grouped: valid fitted planes, closed curves, the frames' mid-planes (those without their frame disabled). */
function symmetrySources(api: AppApi): Array<{ group: string; items: Array<{ value: string; label: string; source: SymmetrySource; disabled: boolean }> }> {
  const st = api.store.state;
  const planes = api.planeResults().filter((p) => p.valid).map((p) => ({ value: `plane:${p.id}`, label: p.label, source: { kind: 'plane', planeId: p.id } as SymmetrySource, disabled: false }));
  const curves = st.curves.filter((c) => c.closed).map((c) => ({ value: `curve:${c.id}`, label: c.label, source: { kind: 'curve', curveId: c.id } as SymmetrySource, disabled: false }));
  const frame = (f: 'technological' | 'specimen', axis: (typeof FRAME_AXES)[number], ok: boolean) => ({ value: `frame:${f}:${axis}`, label: t(`symmetry.frame.${f}`, { axis: axis.toUpperCase() }), source: { kind: 'frame', frame: f, axis } as SymmetrySource, disabled: !ok });
  const frames = [
    ...(st.specimen.type === 'flake' ? [frame('technological', 'x', !!st.flake.axis?.matrix)] : []),
    ...FRAME_AXES.map((a) => frame('specimen', a, !!st.specimen.frame)),
  ];
  return [
    { group: t('symmetry.group.planes'), items: planes },
    { group: t('symmetry.group.curves'), items: curves },
    { group: t('symmetry.group.frames'), items: frames },
  ].filter((g) => g.items.length);
}

const sourceValue = (s: SymmetrySource): string => (s.kind === 'plane' ? `plane:${s.planeId}` : s.kind === 'curve' ? `curve:${s.curveId}` : `frame:${s.frame}:${s.axis}`);

/** Side A of a new reference: for a curve, the side with more scars; else toward the viewer (it does not count for a plane). */
const upHintOf = (api: AppApi, s: SymmetrySource): Vec3 => (s.kind === 'curve' ? api.symmetryUpHint(s.curveId) : api.towardViewer());

/** The "RMS, 95%" row of a symmetry reference's details: open or not (for the session). */
let symmetryMoreOpen = false;

/**
 * The symmetry references: a plane each (a fitted plane, a closed curve's, a frame's mid-plane) and its sides A and B. First
 * the three symmetries (volume, area, shape: 0–1), then the sides' volumes and areas and the mirror deviation. While a reference
 * is computed its values before stay, faded, and the progress shows over them.
 */
function symmetrySection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('symmetry', t('sec.symmetry'), badge);
  const hiddenCount = titlePill(api, el, 'symmetry-list-hidden');
  const list = h('ol', { class: 'arrow-list num-list has-eyes', id: 'symmetry-list', role: 'listbox', 'aria-label': t('sec.symmetry') });
  const menu = h('div', { class: 'popover menu menu-left', id: 'symmetry-add-menu', role: 'menu', hidden: true });
  const fillMenu = () => {
    clear(menu);
    const groups = symmetrySources(api);
    if (!groups.length) menu.append(h('p', { class: 'menu-empty' }, MISSING));
    for (const g of groups) {
      menu.append(h('p', { class: 'menu-group', role: 'presentation' }, g.group));
      for (const it of g.items)
        menu.append(
          h('button', {
            type: 'button', class: 'menu-item', role: 'menuitem', id: `symmetry-add-${it.value.replace(/:/g, '-')}`, disabled: it.disabled,
            onclick: () => {
              api.popovers.close();
              const ref = addSymmetry(api.store, it.source, upHintOf(api, it.source));
              api.selection.set(ref.id);
            },
          }, h('span', { class: 'mono' }, it.label)),
        );
    }
  };
  const add = plusButton(t('symmetry.add'), () => {
    fillMenu();
    api.popovers.toggle(add, menu);
  }, 'symmetry-add');
  add.setAttribute('aria-haspopup', 'menu');
  const inspector = h('div', { class: 'inspector', id: 'symmetry-inspector' });
  body.append(list, h('div', { class: 'menu-wrap' }, add, menu), inspector);
  watchHints(api, inspector);
  let builtFor: string | null = null;
  let label: HTMLInputElement | null = null;
  let note: HTMLInputElement | HTMLTextAreaElement | null = null;
  const progress = h('p', { class: 'symmetry-progress busy-inline', id: 'symmetry-progress', role: 'status', hidden: true });
  const results = h('div', { class: 'symmetry-results', id: 'symmetry-results' });

  const reasonText = (r: SymmetryReason | null | undefined): string | undefined => (r ? t(`symmetry.reason.${r}`) : undefined);

  /** "Computing 42 %" over the values while the reference is computed; nothing once it is all there. */
  const renderProgress = (s: SymmetryRef | undefined) => {
    const p = s ? api.symmetryShown(s.id)?.progress : null;
    progress.hidden = p == null;
    const text = p == null ? '' : t('symmetry.computingShare', { pct: String(Math.round(100 * p)) });
    if (progress.textContent !== text) progress.textContent = text;
  };

  const renderResults = (s: SymmetryRef) => {
    const st = api.store.state;
    const u = st.specimen.unit;
    const shown = api.symmetryShown(s.id);
    const now = shown?.now ?? null, before = shown?.before ?? null;
    const done = shown?.done ?? { sides: false, deviation: false, shape: false };
    /** A value: the present one when its part is there, else the one before (faded), else none (with the reason when there is one). */
    const pick = (part: keyof typeof done, get: (v: SymmetryValues) => number | null, why: (v: SymmetryValues) => SymmetryReason | null) => {
      if (done[part] && now) return { value: get(now), stale: false, reason: get(now) === null ? reasonText(why(now)) : undefined };
      const old = before ? get(before) : null;
      return { value: old, stale: old !== null, reason: undefined };
    };
    const hint = (what: string) => `symmetry:${s.id}|${what}`;
    renderProgress(s);
    rebuildHints(api, results, () => {
      // nothing at all, for the one reason (the plane cuts nothing, say): one line that says why
      const all = [
        pick('sides', (v) => v.volumeSymmetry, (v) => v.reasons.volume),
        pick('sides', (v) => v.areaSymmetry, (v) => v.reasons.area),
        pick('shape', (v) => v.shapeSymmetry, (v) => v.reasons.shape),
        pick('deviation', (v) => v.deviationMean, (v) => v.reasons.deviation),
      ];
      const one = all.some((v) => v.stale) ? null : oneReason(all.map((v) => v.value), all.map((v) => v.reason));
      if (one) {
        results.append(h('div', { class: 'measure-group-empty', id: 'symmetry-empty' }, h('span', { class: 'measure-empty-dash' }, MISSING), h('span', { class: 'measure-empty-why' }, one)));
        return;
      }
      // the three symmetries: one row, a large cell each
      const score = (what: 'volume' | 'area' | 'shape', part: keyof typeof done, get: (v: SymmetryValues) => number | null, why: (v: SymmetryValues) => SymmetryReason | null) => {
        const v = pick(part, get, why);
        const cell = h(
          'div',
          { class: `symmetry-score score-cell${v.value === null ? ' is-missing' : ''}${v.stale ? ' is-stale' : ''}`, id: `symmetry-${what}-cell` },
          h('span', { class: 'symmetry-score-label score-label' }, t(`symmetry.${what}`)),
          h('span', { class: 'symmetry-score-value score-value', id: `symmetry-${what}` }, v.value === null ? MISSING : fmtQuantity('ratio', v.value)),
        );
        // (what it is drawn from: the sides for volume and area, the deviation's colours for shape)
        if (v.value !== null && !v.stale) {
          cell.dataset.hint = hint(what);
          cell.tabIndex = 0;
        }
        if (v.reason) tip(cell, v.reason);
        return cell;
      };
      const scores = h(
        'div',
        { class: 'symmetry-scores score-cells', id: 'symmetry-scores' },
        score('volume', 'sides', (v) => v.volumeSymmetry, (v) => v.reasons.volume),
        score('area', 'sides', (v) => v.areaSymmetry, (v) => v.reasons.area),
        score('shape', 'shape', (v) => v.shapeSymmetry, (v) => v.reasons.shape),
      );
      // the raw values, small
      const sides = (get: (v: SymmetryValues) => number | null, why: (v: SymmetryValues) => SymmetryReason | null, id: string, what: string): MeasureCell & { stale: boolean } => {
        const v = pick('sides', get, why);
        return { id, hint: hint(what), value: v.value, label: id, reason: v.reason, stale: v.stale };
      };
      const cells = [
        [sides((v) => v.volumeA, (v) => v.reasons.volume, 'symmetry-volume-a', 'volume'), sides((v) => v.volumeB, (v) => v.reasons.volume, 'symmetry-volume-b', 'volume')],
        [sides((v) => v.areaA, (v) => v.reasons.area, 'symmetry-area-a', 'area'), sides((v) => v.areaB, (v) => v.reasons.area, 'symmetry-area-b', 'area')],
      ];
      const table = measureTable('symmetry-table', t('symmetry.raw'), 'volume', [t('symmetry.sideA'), t('symmetry.sideB')], [
        { head: cornerOf(t('symmetry.volume'), quantityUnit('volume', u)), kind: 'volume', cells: cells[0] },
        { head: cornerOf(t('symmetry.area'), quantityUnit('area', u)), kind: 'area', cells: cells[1] },
      ]);
      const dev = (get: (v: SymmetryValues) => number | null) => pick('deviation', get, (v) => v.reasons.deviation);
      const devRow = (term: string, get: (v: SymmetryValues) => number | null, id: string) => {
        const v = dev(get);
        const row = measureRow(term, 'length', v.value, u, id, hint('deviation'), v.reason);
        if (v.stale) row.classList.add('is-stale');
        return row;
      };
      const mean = measureList(devRow(t('symmetry.deviation'), (v) => v.deviationMean, 'symmetry-dev-mean'));
      const more = h(
        'details',
        { class: 'symmetry-more', id: 'symmetry-more', open: symmetryMoreOpen || undefined },
        h('summary', { class: 'symmetry-more-head', id: 'symmetry-more-head' }, t('symmetry.more')),
        measureList(devRow(t('symmetry.rms'), (v) => v.deviationRms, 'symmetry-dev-rms'), devRow(t('symmetry.p95'), (v) => v.deviationP95, 'symmetry-dev-p95')),
      ) as HTMLDetailsElement;
      more.addEventListener('toggle', () => (symmetryMoreOpen = more.open));
      results.append(scores, h('div', { class: 'symmetry-raw', id: 'symmetry-raw' }, table, mean, more));
      for (const c of cells.flat()) if (c.stale) results.querySelector(`#${c.id}`)?.classList.add('is-stale');
    });
  };

  const renderInspector = () => {
    const id = api.selection.id;
    const s = id ? api.store.symmetryRef(id) : undefined;
    if (!s) {
      clear(inspector);
      builtFor = null;
      return;
    }
    if (builtFor !== s.id) {
      builtFor = s.id;
      clear(inspector);
      const labelRow = textRow('symmetry-label', t('symmetry.label'), s.label, (v) => setSymmetryLabel(api.store, s.id, v), { mono: true });
      label = labelRow.input as HTMLInputElement;
      const select = h('select', { id: 'symmetry-source', class: 'ctl-select' }) as HTMLSelectElement;
      select.addEventListener('change', () => {
        const it = symmetrySources(api).flatMap((g) => g.items).find((x) => x.value === select.value);
        if (it) setSymmetrySource(api.store, s.id, it.source, upHintOf(api, it.source));
      });
      const sourceRow = h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'symmetry-source' }, t('symmetry.source')), h('div', { class: 'ctl-with-tag' }, select, h('span', { id: 'symmetry-bicone', hidden: true }, biconeTag())));
      const noteBox = noteRow('symmetry-note', s.note, (v) => setSymmetryNote(api.store, s.id, v));
      note = noteBox.input;
      const actions = h(
        'div',
        { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-sm', id: 'symmetry-swap', onclick: () => swapSymmetry(api.store, s.id) }, icon(ICONS.swap), h('span', {}, t('symmetry.swap'))),
        deleteButton('symmetry-delete', () => deleteSymmetry(api.store, s.id)),
      );
      inspector.append(labelRow.el, sourceRow, progress, results, noteBox.el, actions);
    }
    // the parts that follow the reference and its results
    (inspector.querySelector('#symmetry-bicone') as HTMLElement).hidden = !fromBicone(api, s.id);
    softSet(label!, s.label);
    softSet(note!, s.note);
    const select = inspector.querySelector('#symmetry-source') as HTMLSelectElement;
    const groups = symmetrySources(api);
    const current = sourceValue(s.source);
    clear(select);
    for (const g of groups) select.append(h('optgroup', { label: g.group }, ...g.items.map((it) => h('option', { value: it.value, disabled: it.disabled }, it.label))));
    // a source that is gone stays listed, so that it can be seen and changed
    if (!groups.some((g) => g.items.some((it) => it.value === current))) select.append(h('option', { value: current }, symmetrySourceText(api, s)));
    select.value = current;
    renderResults(s);
  };

  const refresh = (kind: RefreshKind) => {
    if (!['all', 'symmetry', 'planes', 'curves', 'selection', 'mesh', 'specimen', 'flake', 'hidden', 'measure'].includes(kind)) return;
    const st = api.store.state;
    setCount(badge, st.symmetry.length);
    hiddenCount.set(st.symmetry.map((s) => s.id));
    add.disabled = !api.hasMesh();
    list.hidden = st.symmetry.length === 0;
    clear(list);
    const sel = api.selection.id;
    for (const s of st.symmetry) {
      const isSel = s.id === sel;
      const shown = api.symmetryShown(s.id);
      // the shape symmetry; while computed, an ellipsis
      const value = shown && shown.progress !== null ? '…' : fmtQuantity('ratio', shown?.now?.shapeSymmetry ?? null);
      const li = h(
        'li',
        { class: `arrow-row symmetry-row${api.isHidden(s.id) ? ' is-hidden' : ''}`, role: 'option', 'aria-selected': String(isSel), 'data-id': s.id, onclick: () => api.selection.set(s.id) },
        h('span', { class: 'chip', style: `--chip:${planeColor(s.label)}` }),
        h('span', { class: 'arrow-id mono' }, s.label),
        h('span', { class: 'arrow-meta' }, fromBicone(api, s.id) ? biconeTag() : null, symmetrySourceText(api, s)),
        ...valueCells([value, '']),
        rowEye(api, s.id, s.label),
      );
      list.append(li);
      if (isSel) requestAnimationFrame(() => revealInList(list, li));
    }
    renderInspector();
  };
  refresh('all');
  // only the progress moved: the line over the values, and the list's ellipses stay
  const onProgress = () => {
    const id = api.selection.id;
    renderProgress(id ? api.store.symmetryRef(id) : undefined);
  };
  return { el, refresh, progress: onProgress };
}

/** The standard directions of a section, in the words of the profiles panel. */
const DIRECTION_TEXT: Record<SectionDirection, string> = { cross: 'profile.cross', long: 'profile.long', parallel: 'section.parallel' };

/** At most one decimal: "50", "33.3". */
const oneDecimal = (v: number): string => fmtNum(Math.round(v * 10) / 10, 1).replace('.0', '');

/** "Tilted 12°", under 10° with a decimal. */
const tiltText = (deg: number): string => t('section.tilted', { deg: deg < 10 ? oneDecimal(deg) : fmtNum(deg, 0) });

/** The unit of a section's distances, "units" when none is stated. */
const sectionUnit = (api: AppApi): string => quantityUnit('length', api.store.state.specimen.unit) || t('section.units');

/** Where a section is, for its row: "Cross-section 50%", "Tilted 12°"; without a specimen frame how far it is from the model's centre. */
function sectionPlaceText(api: AppApi, id: string): string {
  const w = api.sectionWhere(id);
  if (!w) return '';
  if (!w.cuts) return t('section.cutsNothing');
  if (w.direction) return `${t(DIRECTION_TEXT[w.direction])} ${oneDecimal(w.pct!)}%`;
  return w.tilt !== null ? tiltText(w.tilt) : t('section.fromCentre', { d: `${fmtSampling(w.length, api.store.state.specimen.unit, 1)} ${sectionUnit(api)}` });
}

/**
 * The selected section's direction and position. They are made once: the position may be being typed while the card is drawn anew, and
 * both follow a section that is being dragged.
 */
function sectionPlaceRows(api: AppApi, id: () => string): { els: HTMLElement[]; refresh: () => void } {
  const noFrame = () => !api.store.state.specimen.frame;
  const tilt = h('span', { class: 'section-tilt', id: 'section-tilt' });
  const direction = segmented('section-dir', null, SECTION_DIRECTIONS.map((d) => ({ value: d, label: t(DIRECTION_TEXT[d]) })), '', (v) => {
    if (!noFrame()) api.orientSection(id(), v as SectionDirection);
    refresh();
  });
  direction.el.setAttribute('aria-label', t('section.direction'));
  // not `disabled`: the reason has to show on hover in every browser
  tips.attach(direction.el, () => (noFrame() ? { label: t('section.noFrame') } : null));
  const box = h('input', { id: 'section-pos', class: 'ctl-text mono', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  const after = h('span', { class: 'mono', id: 'section-pos-after' });
  /** A position as the box has it: % of the model's extent to one decimal, or the distance from its centre to as many as the unit wants. */
  const rounded = (v: number, pct: boolean): number => (pct ? Math.round(v * 10) / 10 : Number(fmtSampling(v, api.store.state.specimen.unit, 1)));
  const boxText = (): string => {
    const w = api.sectionWhere(id());
    return w ? String(rounded(w.pct ?? w.length, w.pct !== null)) : '';
  };
  box.addEventListener('change', () => {
    const typed = box.value.trim().replace(/%$/, '').replace(',', '.');
    const v = typed ? Number(typed) : NaN;
    const w = api.sectionWhere(id());
    if (w && Number.isFinite(v)) api.placeSection(id(), rounded(v, w.pct !== null));
    box.value = boxText();
  });
  const refresh = () => {
    const w = api.sectionWhere(id());
    const off = noFrame();
    direction.set(w?.direction ?? '');
    for (const b of direction.el.children) {
      b.setAttribute('aria-disabled', String(off));
      b.classList.toggle('is-disabled', off);
    }
    tilt.textContent = w && !w.direction && w.tilt !== null ? tiltText(w.tilt) : '';
    softSet(box, boxText());
    const unit = sectionUnit(api);
    after.textContent = !w ? '' : w.pct !== null ? `% · ${fmtSampling(w.length, api.store.state.specimen.unit, 1)} ${unit}` : `${unit} · ${t('section.centre')}`;
  };
  return {
    els: [
      h('div', { class: 'ctl' }, h('div', { class: 'section-dir-head' }, h('span', { class: 'ctl-label' }, t('section.direction')), tilt), direction.el),
      h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'section-pos' }, t('profile.position')), h('div', { class: 'section-pos-row' }, box, after)),
    ],
    refresh,
  };
}

function sectionsSection(api: AppApi): Section {
  const badge = h('span', { class: 'badge mono' }, '0');
  const { el, body } = section('sections', t('sec.sections'), badge);
  const list = h('ol', { class: 'arrow-list', id: 'section-list', role: 'listbox', 'aria-label': t('sec.sections') });
  // one in the middle in each standard direction; the equal divisions
  const menu = h('div', { class: 'popover menu menu-left', id: 'section-add-menu', role: 'menu', hidden: true });
  const fillMenu = () => {
    clear(menu);
    const off = !api.store.state.specimen.frame;
    if (off) menu.append(h('p', { class: 'menu-empty', id: 'section-add-why' }, t('section.noFrame')));
    const item = (key: string, text: string, direction: SectionDirection, pcts: readonly number[]) =>
      menu.append(h('button', { type: 'button', class: 'menu-item', role: 'menuitem', id: `section-add-${key}`, disabled: off, onclick: () => (api.popovers.close(), api.addSectionsAt(direction, pcts)) }, text));
    for (const d of SECTION_DIRECTIONS) item(d, t(DIRECTION_TEXT[d]), d, [SECTION_MIDDLE_PCT]);
    item('quarters', t('section.quarters'), 'cross', SECTION_QUARTERS);
  };
  const add = plusButton(t('section.add'), () => {
    fillMenu();
    api.popovers.toggle(add, menu);
    if (!menu.hidden) menu.scrollIntoView({ block: 'nearest' });
  }, 'section-add');
  add.setAttribute('aria-haspopup', 'menu');
  const inspector = h('div', { class: 'inspector', id: 'section-inspector' });
  body.append(list, h('div', { class: 'menu-wrap' }, add, menu), inspector);
  // the label box stays while the same section is shown: typing in it changes the section, and so this panel
  const head = h('div', { class: 'insp-head' });
  const place = sectionPlaceRows(api, () => builtFor);
  const rest = h('div', { class: 'section-insp-body' });
  let label: HTMLInputElement | null = null;
  let builtFor = '';
  const dragged = () => {
    const row = [...list.children].find((x) => (x as HTMLElement).dataset.id === builtFor);
    if (!row) return;
    row.querySelector('.arrow-meta')!.textContent = sectionPlaceText(api, builtFor);
    place.refresh();
  };
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'sections', 'selection', 'mesh', 'specimen'].includes(kind)) return;
    const st = api.store.state;
    add.disabled = !api.hasMesh();
    setCount(badge, st.sections.length);
    list.hidden = st.sections.length === 0;
    clear(list);
    const sel = api.selection.id;
    for (const s of st.sections) {
      const isSel = s.id === sel;
      list.append(
        h(
          'li',
          { class: 'arrow-row section-row', role: 'option', 'aria-selected': String(isSel), 'data-id': s.id, onclick: () => api.selection.set(s.id) },
          h('span', { class: 'chip chip-line', style: `--chip:${isSel ? SECTION_COLORS.selected : SECTION_COLORS.line}` }),
          h('span', { class: 'arrow-id mono' }, s.label),
          h('span', { class: 'arrow-meta' }, sectionPlaceText(api, s.id)),
          h('span', { class: 'arrow-len' }, s.inFigure ? t('section.inFigure') : ''),
        ),
      );
    }
    const s = sel ? api.store.section(sel) : undefined;
    if (!s) {
      clear(inspector);
      builtFor = '';
      return;
    }
    if (builtFor !== s.id || !label || !inspector.contains(head)) {
      builtFor = s.id;
      clear(head);
      const box = h('input', { id: 'section-insp-label', class: 'ctl-text mono insp-label', type: 'text', 'aria-label': t('arrows.label'), autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
      box.value = s.label;
      box.addEventListener('input', () => setSectionLabel(api.store, s.id, box.value));
      head.append(box);
      label = box;
      clear(inspector);
      inspector.append(head, ...place.els, rest);
    } else softSet(label, s.label);
    place.refresh();
    clear(rest);
    const keep = segmented('section-keep', t('section.keep'), (['both', 'front', 'back'] as const).map((k) => ({ value: k, label: t(`section.keep.${k}`) })), s.keep, (v) =>
      updateSection(api.store, s.id, { keep: v as 'both' | 'front' | 'back' }),
    );
    const fill = segmented('section-fill', t('section.fill'), (['solid', 'hatch'] as const).map((k) => ({ value: k, label: t(`section.fill.${k}`) })), s.fill, (v) =>
      updateSection(api.store, s.id, { fill: v as 'solid' | 'hatch' }),
    );
    const inFigure = checkbox('section-in-figure', t('section.inFigure'), s.inFigure, (on) => updateSection(api.store, s.id, { inFigure: on }));
    rest.append(
      keep.el,
      fill.el,
      inFigure,
      h(
        'div',
        { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'section-png', onclick: () => api.exportSection(s.id, 'png') }, 'PNG'),
        h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'section-svg', onclick: () => api.exportSection(s.id, 'svg') }, 'SVG'),
        deleteButton('section-delete', () => deleteSection(api.store, s.id)),
      ),
    );
  };
  refresh('all');
  return { el, refresh, dragged };
}

// ---------------------------------------------------------------- workspace

function workspaceSection(api: AppApi): Section {
  const { el, body } = section('workspace', t('sec.workspace'));
  const name = h('div', { class: 'checks-row' });
  const typeFilter = h('select', { id: 'workspace-type', class: 'ctl-select', 'aria-label': t('workspace.type') }, h('option', { value: '' }, t('workspace.type.all')), ...SPECIMEN_TYPES.map((x) => h('option', { value: x }, t(`specimen.type.${x}`)))) as HTMLSelectElement;
  const filter = h('input', { id: 'workspace-filter', class: 'ctl-text', type: 'search', placeholder: t('workspace.filter'), 'aria-label': t('workspace.filter'), autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  // the models: only the rows in view are made (folders of a thousand models stay quick)
  const ROW = 28;
  const list = h('div', { class: 'ws-list', id: 'workspace-list', role: 'listbox', 'aria-label': t('sec.workspace') });
  const spacer = h('div', { class: 'ws-spacer' });
  list.append(spacer);
  const prev = h('button', { type: 'button', class: 'icon-btn', id: 'workspace-prev', title: `${t('workspace.prev')} (PageUp)`, 'aria-label': t('workspace.prev'), onclick: () => api.stepWorkspace(-1) }, icon(ICONS.up)) as HTMLButtonElement;
  const next = h('button', { type: 'button', class: 'icon-btn', id: 'workspace-next', title: `${t('workspace.next')} (PageDown)`, 'aria-label': t('workspace.next'), onclick: () => api.stepWorkspace(1) }, icon(ICONS.down)) as HTMLButtonElement;
  const nextNew = h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'workspace-next-new', title: `${t('workspace.nextNew')} (Shift+PageDown)`, onclick: () => api.nextUnstarted() }, t('workspace.nextNew')) as HTMLButtonElement;
  const download = iconButton(ICONS.download, t('workspace.downloadProjects'), () => void api.downloadProjects(), { id: 'workspace-download' });
  const bar = h('progress', { id: 'batch-progress', max: 1, value: 0 }) as HTMLProgressElement;
  const barText = h('span', { class: 'mono', id: 'batch-status' });
  const cancel = iconButton(ICONS.close, t('dlg.cancel'), () => api.cancelBatch(), { id: 'batch-cancel' });
  const progress = h('div', { class: 'batch-row' }, barText, bar, cancel);
  // what a model not yet annotated becomes: the same choice as the start page's and the specimen panel's
  const newType = segmented('workspace-new-type', t('workspace.newType'), SPECIMEN_TYPES.map((x) => ({ value: x, label: t(`specimen.type.${x}`) })), api.newSpecimenTypeOf(), (v) => api.setNewSpecimenType(v as SpecimenType));
  newType.el.classList.add('workspace-new-type');
  // the frame the folder's cores and generic specimens start with
  const defaultFrame = h(
    'select',
    { id: 'workspace-default-frame', class: 'ctl-select', onchange: () => api.setDefaultFrame(defaultFrame.value as DefaultFrame) },
    h('option', { value: 'none' }, t('workspace.defaultFrame.none')),
    h('option', { value: 'normals' }, t('frame.fromNormals')),
    h('option', { value: 'vertices' }, t('frame.src.vertices')),
    h('option', { value: 'model' }, t('frame.fromModel')),
  ) as HTMLSelectElement;
  const frameRow = h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'workspace-default-frame' }, t('workspace.defaultFrame')), defaultFrame);
  body.append(newType.el, frameRow, name, h('div', { class: 'workspace-filters' }, filter, typeFilter), list, h('div', { class: 'workspace-nav' }, prev, next, nextNew, download), progress);

  let shown: number[] = [];
  let lastIndex = -2;
  const renderRows = () => {
    const ws = api.workspaceInfo();
    if (!ws) return;
    const from = Math.max(0, Math.floor(list.scrollTop / ROW) - 4);
    const to = Math.min(shown.length, from + Math.ceil((list.clientHeight || 10 * ROW) / ROW) + 8);
    for (const r of [...list.querySelectorAll('.ws-row')]) r.remove();
    for (let k = from; k < to; k++) {
      const i = shown[k];
      const started = ws.started[i];
      list.append(
        h(
          'div',
          { class: 'ws-row', role: 'option', 'data-index': String(i), 'aria-selected': String(i === ws.index), style: `top:${k * ROW}px`, title: ws.meshes[i], onclick: () => !api.batchInfo() && void api.openWorkspaceMesh(i) },
          h('span', { class: `ws-dot${started ? ' is-started' : ''}`, title: t(started ? 'workspace.started' : 'workspace.notStarted'), 'aria-label': t(started ? 'workspace.started' : 'workspace.notStarted') }),
          h('span', { class: 'ws-path mono' }, ws.meshes[i]),
          ws.types[i] ? h('span', { class: 'ws-type', 'data-type': ws.types[i] }, t(`specimen.type.${ws.types[i]}`)) : null,
          ws.completion[i] ? h('span', { class: 'ws-done mono', 'data-done': String(ws.completion[i]!.done === ws.completion[i]!.total) }, `${ws.completion[i]!.done}/${ws.completion[i]!.total}`) : null,
          ws.gm[i] ? h('span', { class: 'ws-gm mono', 'data-done': String(ws.gm[i]!.done), title: ws.gm[i]!.flagged ? t('gm.flagged', { n: ws.gm[i]!.flagged }) : undefined }, `GM ${ws.gm[i]!.done ? '✓' : '○'}`) : null,
          ws.template === ws.meshes[i] ? h('span', { class: 'ws-template' }, t('workspace.template')) : null,
          ws.toAlign[i] ? h('span', { class: 'ws-align' }, t('workspace.toAlign')) : null,
        ),
      );
    }
  };
  list.addEventListener('scroll', () => requestAnimationFrame(renderRows));
  const applyFilter = () => {
    const ws = api.workspaceInfo();
    if (!ws) return;
    const q = filter.value.trim().toLowerCase();
    const type = typeFilter.value;
    shown = ws.meshes.flatMap((m, i) => ((!q || m.toLowerCase().includes(q)) && (!type || ws.types[i] === type) ? [i] : []));
    spacer.style.height = `${shown.length * ROW}px`;
    list.style.height = `${Math.max(1, Math.min(shown.length, 10)) * ROW + 2}px`;
    renderRows();
  };
  filter.addEventListener('input', applyFilter);
  typeFilter.addEventListener('change', applyFilter);

  const refresh = (kind: RefreshKind) => {
    // (the specimen panel sets it as well)
    if (['all', 'workspace', 'mesh', 'specimen'].includes(kind)) newType.set(api.newSpecimenTypeOf());
    if (!['all', 'workspace', 'mesh'].includes(kind)) return;
    const ws = api.workspaceInfo();
    if (!ws) return;
    defaultFrame.value = api.defaultFrame();
    clear(name);
    name.append(h('span', { class: 'workspace-name', id: 'workspace-name' }, ws.name), ws.writable ? h('span') : h('span', { class: 'tag', id: 'workspace-readonly' }, t('workspace.readOnly')));
    const b = api.batchInfo();
    applyFilter();
    // the open model in view
    if (ws.index !== lastIndex) {
      lastIndex = ws.index;
      const k = shown.indexOf(ws.index);
      if (k >= 0 && (k * ROW < list.scrollTop || (k + 1) * ROW > list.scrollTop + list.clientHeight)) {
        list.scrollTop = Math.max(0, k * ROW - list.clientHeight / 2);
        renderRows();
      }
    }
    prev.disabled = !!b || ws.index <= 0;
    next.disabled = !!b || ws.index >= ws.meshes.length - 1;
    nextNew.disabled = !!b || (ws.started.every(Boolean) && !ws.toAlign.some(Boolean));
    list.classList.toggle('is-busy', !!b);
    download.hidden = ws.writable;
    download.disabled = !!b || !ws.undownloaded;
    download.classList.toggle('btn-primary', ws.undownloaded > 0);
    progress.hidden = !b;
    if (b) {
      bar.max = b.total;
      bar.value = b.done;
      const what = t(b.kind === 'measure' ? 'workspace.exportAll' : 'workspace.batchFigures');
      const state = b.paused ? t('workspace.paused') : b.eta !== null ? t('workspace.eta', { t: fmtDuration(b.eta) }) : '';
      barText.textContent = [`${what} ${b.done} / ${b.total}`, state].filter(Boolean).join(' · ');
    }
  };
  refresh('all');
  return { el, refresh, visible: () => !!api.workspaceInfo() };
}

// ---------------------------------------------------------------- compare

function observersSection(api: AppApi): Section {
  const { el, body } = section('observers', t('sec.observers'));
  const list = h('ol', { class: 'arrow-list', id: 'observer-list', 'aria-label': t('sec.observers') });
  const add = addButton(t('compare.add'), () => api.addObserverFiles(), 'compare-add');
  const addFolder = addButton(t('compare.addFolder'), () => void api.addFolderObservers(), 'compare-add-folder');
  const gate = h('input', { id: 'compare-gate', class: 'ctl-text mono', type: 'number', min: 0, step: 'any' }) as HTMLInputElement;
  gate.addEventListener('change', () => api.setCompareGate(Number(gate.value)));
  const unit = h('span', { class: 'gate-unit mono' });
  body.append(list, add, addFolder, h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'compare-gate' }, t('compare.gate')), h('div', { class: 'gate-row' }, gate, unit)));
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'compare', 'mesh', 'specimen', 'workspace'].includes(kind)) return;
    clear(list);
    for (const o of api.observerList()) {
      const box = h('input', { type: 'checkbox', checked: o.included, 'aria-label': o.label }) as HTMLInputElement;
      box.addEventListener('change', () => api.setObserverIncluded(o.id, box.checked));
      list.append(
        h(
          'li',
          { class: 'arrow-row observer-row', 'data-id': o.id },
          box,
          h('span', { class: 'chip', style: `--chip:${o.color}` }),
          h('span', { class: 'arrow-meta observer-name', title: o.fileName }, o.label),
          o.current ? h('span') : h('button', { type: 'button', class: 'icon-btn', 'data-act': 'remove', title: t('compare.remove'), 'aria-label': t('compare.remove'), onclick: () => api.removeObserver(o.id) }, icon(ICONS.close)),
        ),
      );
    }
    add.disabled = !api.hasMesh();
    addFolder.hidden = !api.workspaceInfo();
    addFolder.disabled = !api.hasMesh();
    softSet(gate, String(api.compareGate()));
    unit.textContent = api.store.state.specimen.unit;
  };
  refresh('all');
  return { el, refresh };
}

/** The groups of the agreement table, in order; region rows include the per-triangle type agreement. */
const AGREE_GROUPS: Array<[string, string[]]> = [
  ['technological_axis', ['technological_axis']],
  ['arrow', ['arrow']],
  ['scar_attribute', ['scar_attribute']],
  ['curve', ['curve']],
  ['region', ['region', 'region_type']],
  ['landmark', ['landmark']],
  ['semilandmark', ['semilandmark']],
  ['relation', ['relation']],
  ['measurement', ['measurement']],
];

/** Item types whose rows compare pairs of drawn items: a click shows the most different pair. */
const AGREE_PAIRS = new Set(['arrow', 'curve', 'landmark', 'semilandmark']);

/** A κ this close to 0 has its hover say the agreement rate too (very uneven categories keep κ near 0 however alike the ratings). */
const KAPPA_NEAR_ZERO = 0.05;

function agreementSection(api: AppApi): Section {
  const { el, body } = section('agreement', t('sec.agreement'));
  const status = h('p', { class: 'agree-status', id: 'agreement-status' });
  const table = h('div', { class: 'agree-wrap', id: 'agreement-table' });
  const none = h('p', { class: 'agree-empty', id: 'agreement-empty', hidden: true }, t('agree.none'));
  body.append(status, table, none);
  const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
  const refresh = (kind: RefreshKind) => {
    if (!['all', 'compare', 'mesh', 'specimen'].includes(kind)) return;
    const busy = api.agreementBusy();
    status.textContent = busy ? t('compare.computing') : '';
    status.hidden = !busy;
    const res = api.agreementResult();
    clear(table);
    none.hidden = true;
    if (!res) return;
    const u = api.store.state.specimen.unit;
    /** What kind of quantity a metric is (its decimals and unit). */
    const kindOf = (metric: string, itemType: string, key: string): Quantity => {
      if (metric.endsWith('_deg')) return 'angle';
      if (metric === 'area') return 'area';
      if (['start_distance', 'end_distance', 'mean_distance', 'hausdorff', 'pop_distance', 'distance'].includes(metric)) return 'length';
      // manual measurements, by label
      if (itemType === 'measurement') {
        const m = api.store.state.measurements.find((x) => x.label === key);
        if (m) return m.type === 'angle' ? 'angle' : 'length';
      }
      return 'ratio';
    };
    const unitOf = (metric: string, itemType: string, key: string): string => quantityUnit(kindOf(metric, itemType, key), u);
    const keyName = (itemType: string, key: string): string => {
      if (itemType === 'scar_attribute') {
        const f = SCAR_FIELDS.find((x) => x.key === key);
        return f ? tl(f.label) : key;
      }
      // the scar regions' rows are pooled over the pairs ('*')
      if (itemType === 'region' && (key === '*' || key.includes('|'))) return t('agree.scarRegions');
      if (itemType === 'region') return fieldText(REGION_FIELDS[0], key);
      if (itemType === 'region_type') return t('agree.regionTypes');
      if (itemType === 'measurement') return key;
      return '';
    };
    const focus = api.agreementFocus();
    // pairs of observers in the order they come, the joint (Fleiss) rows last
    const pairs = [...new Map(res.rows.map((r) => [`${r.a}\u0000${r.b}`, [r.a, r.b] as const])).values()];
    const sections: HTMLElement[] = [];
    for (const [group, types] of AGREE_GROUPS) {
      for (const [a, b] of pairs) {
        const rows = res.rows.filter((r) => types.includes(r.itemType) && r.a === a && r.b === b);
        if (!rows.length) continue;
        const who = b ? `${a} – ${b}` : t('agree.all');
        const value = (type: string, key: string, metric: string) => rows.find((r) => r.itemType === type && r.itemKey === key && r.metric === metric)?.value;
        // how the items were paired
        let pairing: string;
        if (group === 'arrow' || group === 'curve') {
          const m = value(group, 'all', 'matched') ?? 0, ua = value(group, 'all', 'unmatched_a') ?? 0, ub = value(group, 'all', 'unmatched_b') ?? 0;
          // neither observer drew any: nothing to show
          if (m + ua + ub === 0) continue;
          pairing = t('agree.pairing', { m, n: m + ua, a, ua, b, ub });
        } else if (group === 'region') {
          // scar regions are paired; region types are compared over the area both observers typed
          const n = new Set(rows.filter((r) => r.itemType === 'region' && r.itemKey.includes('|')).map((r) => r.itemKey)).size;
          const area = value('region_type', 'all', 'area');
          pairing = [n ? t('agree.paired', { n }) : '', area !== undefined ? `${t('agree.metric.area')} ${fmtQuantity('area', area)} ${unitOf('area', 'region_type', 'all')}`.trim() : ''].filter(Boolean).join(' · ');
        } else if (group === 'technological_axis') {
          // one axis each: nothing to pair
          pairing = '';
        } else {
          const n = rows.find((r) => r.metric === 'n_items')?.value ?? new Set(rows.filter((r) => r.itemKey !== 'all').map((r) => r.itemKey)).size;
          pairing = t('agree.paired', { n });
        }
        const lines: HTMLElement[] = [];
        // one line per metric (and per key where the key names a quantity)
        const perKey = group === 'scar_attribute' || group === 'region' || group === 'measurement';
        const seen = new Map<string, { type: string; key: string; keys: Set<string>; metric: string; values: number[]; undefinedCount: number }>();
        for (const r of rows) {
          if (['matched', 'unmatched_a', 'unmatched_b', 'n_items'].includes(r.metric) || (r.itemType === 'region_type' && r.metric === 'area')) continue;
          const keyed = perKey && (r.itemType !== 'region' || !r.itemKey.includes('|'));
          const id = `${r.itemType}\u0000${keyed ? r.itemKey : '*'}\u0000${r.metric}`;
          const g = seen.get(id) ?? seen.set(id, { type: r.itemType, key: keyed ? r.itemKey : '*', keys: new Set(), metric: r.metric, values: [], undefinedCount: 0 }).get(id)!;
          g.keys.add(r.itemKey);
          if (Number.isFinite(r.value)) g.values.push(r.value);
          else g.undefinedCount++;
        }
        for (const g of seen.values()) {
          const name = [g.key === '*' && g.type !== 'region' ? '' : keyName(g.type, g.key), t(`agree.metric.${g.metric}`)].filter(Boolean).join(' · ');
          const v = mean(g.values);
          // κ: undefined when one category was all either used; near 0 its hover gives the agreement rate as well
          let kappaWhy: string | undefined;
          if (g.metric.endsWith('_kappa')) {
            if (!g.values.length && g.undefinedCount) kappaWhy = t('agree.kappaUndefined');
            else if (g.values.length && Math.abs(v) < KAPPA_NEAR_ZERO) {
              const rate = rows.find((r) => r.itemType === g.type && g.keys.has(r.itemKey) && r.metric === 'agreement')?.value;
              if (rate !== undefined && Number.isFinite(rate)) kappaWhy = t('agree.kappaNearZero', { rate: fmtQuantity('ratio', rate) });
            }
          }
          const clickable = AGREE_PAIRS.has(g.type) && g.values.length > 0;
          const rowKey = `${g.type}|${g.metric}|${a}|${b}`;
          const q = kindOf(g.metric, g.type, g.key);
          const valueCell = h('td', { class: 'num' }, fmtQuantity(q, v));
          if (kappaWhy) tip(valueCell, kappaWhy);
          const tr = h(
            'tr',
            {
              'data-item': g.type,
              'data-metric': g.metric,
              class: `${clickable ? 'is-clickable' : ''}${focus === rowKey ? ' is-focused' : ''}`,
              title: g.values.length > 1 ? `n = ${g.values.length} · max ${fmtQuantity(q, Math.max(...g.values))}` : undefined,
              onclick: clickable ? () => api.focusAgreement(g.type, g.metric, a, b) : undefined,
            },
            h('td', {}, name),
            valueCell,
            h('td', { class: 'agree-unit' }, quantityUnit(q, u)),
          );
          lines.push(tr);
        }
        sections.push(
          h(
            'tbody',
            { 'data-group': group },
            h('tr', { class: 'agree-group' }, h('th', { colspan: 3 }, `${t(`agree.group.${group}`)} · ${who}`)),
            pairing ? h('tr', { class: 'agree-pairing' }, h('td', { colspan: 3 }, pairing)) : null,
            ...lines,
          ),
        );
      }
    }
    if (sections.length) table.append(h('table', { class: 'agree-table' }, ...sections));
    // every group was empty for both observers
    else none.hidden = false;
  };
  refresh('all');
  // nothing to compare before a second observer
  return { el, refresh, visible: () => api.observerList().filter((o) => o.included).length >= 2 };
}

const ALL_MODES: AppMode[] = ['annotate', 'measure', 'retouch', 'present', 'compare'];

/** The sidebar sections, in order, and the work modes that show them. */
const SECTIONS: Array<[(api: AppApi) => Section, AppMode[]]> = [
  [workspaceSection, ALL_MODES],
  // the orientation just over the figure, whose preview follows it
  [sectionsSection, ['present']],
  [orientationSection, ['present']],
  [figureSection, ['present']],
  [axisSection, ['annotate']],
  [arrowsSection, ['annotate']],
  [relationsSection, ['annotate']],
  [curvesSection, ['annotate']],
  [workingEdgesSection, ['annotate']],
  [(api) => regionsSection(api, (id, type) => api.setRegionType(id, type)), ['annotate']],
  [landmarksSection, ['annotate']],
  [gmSection, ['annotate']],
  [flakeSection, ['measure']],
  [measureAutoSection, ['measure']],
  [edgeAngleSection, ['measure']],
  [edgeSinuositySection, ['measure']],
  [measureManualSection, ['measure']],
  [planesSection, ['measure']],
  [symmetrySection, ['measure']],
  [retouchIndicesSection, ['retouch']],
  [retouchParamsSection, ['retouch']],
  [retouchSegmentsSection, ['retouch']],
  [retouchAnglesSection, ['retouch']],
  [observersSection, ['compare']],
  [agreementSection, ['compare']],
];

export interface Sidebar {
  el: HTMLElement;
  refresh: (kind: RefreshKind) => void;
  /** The mode changed: its cards come in from the right. */
  enter: () => void;
  /** The display settings, for the panel over the view. */
  displayEl: HTMLElement;
  /** The volumetric configuration, for its panel over the view, and its title bar's pill. */
  configEl: HTMLElement;
  configPill: HTMLElement;
  /** The selected curve's or region's type: open the box for the user's own text. */
  openCustomType: () => void;
  /** A tool was chosen: open its section and fold the others but the folder's (choosing Select changes nothing). */
  focusTool: (tool: string) => void;
  /** Open a section and fold the others but the folder's. */
  focusSection: (id: string) => void;
  /** Open a section, the others as they are; the keyboard's focus goes to `focus` in it (a selector). */
  openSection: (id: string, focus?: string) => void;
  /** A section is on screen and not folded. */
  sectionOpen: (id: string) => boolean;
}

/** The section each tool works in: switching to the tool opens it and folds the others. */
const TOOL_SECTIONS: Record<string, string> = {
  draw: 'arrows',
  axis: 'axis',
  curve: 'curves',
  'working-edge': 'working-edges',
  region: 'regions',
  relation: 'relations',
  sequence: 'relations',
  landmark: 'landmarks',
  'measure-distance': 'measure-manual',
  'measure-geodesic': 'measure-manual',
  'measure-angle': 'measure-manual',
  section: 'sections',
};

/** Where the selected object is shown: its section and the part to bring into view. */
function selectionTarget(api: AppApi): [string, string] | null {
  const id = api.selection.id;
  const st = api.store;
  if (!id) return null;
  if (st.state.flake.axis?.id === id) return ['axis', '#axis-row'];
  if (st.scar(id)) return ['arrows', '#arrow-inspector'];
  if (st.workingEdge(id)) return ['working-edges', '#working-edge-inspector'];
  if (st.curve(id)) return api.mode === 'measure' ? ['edge-angle', '#edge-angle-list [aria-selected="true"]'] : ['curves', '#curve-inspector'];
  if (st.region(id)) return ['regions', '#region-inspector'];
  if (st.relation(id)) return ['relations', '#relation-inspector'];
  if (st.sequence(id)) return ['relations', '#sequence-inspector'];
  if (st.landmark(id)) return ['landmarks', '#landmark-inspector'];
  if (st.semilandmarkSet(id)) return ['landmarks', '#semilandmark-inspector'];
  if (st.measurement(id)) return ['measure-manual', '#measure-list [aria-selected="true"]'];
  if (st.plane(id)) return ['planes', '#plane-inspector'];
  if (st.section(id)) return ['sections', '#section-inspector'];
  return null;
}

export function buildSidebar(api: AppApi): Sidebar {
  const el = h('aside', { class: 'sidebar', id: 'sidebar' });
  const sections = SECTIONS.map(([make, modes]) => {
    const s = make(api);
    // before a model is open: the section's title alone, grey, as a card that does not open
    const title = s.el.querySelector('.panel-title')?.textContent ?? '';
    const ghost = h('div', { class: 'panel panel-ghost', id: `ghost-${s.el.id.replace(/^sec-/, '')}`, 'aria-disabled': 'true', hidden: true }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, title)));
    return { ...s, modes, ghost };
  });
  for (const s of sections) el.append(s.el, s.ghost);
  const display = displaySection(api);
  const config = configurationPanel(api);
  const exportBtn = h('button', { type: 'button', class: 'btn btn-block', id: 'btn-export', onclick: () => api.openExport() }, icon(ICONS.download), t('export.button'));
  const foot = h('div', { class: 'sidebar-foot' }, exportBtn);
  el.append(foot);
  // before a model is open the sidebar has the mode's sections as grey titles (the view offers the ways to open one)
  const showMode = () => {
    const has = api.hasMesh();
    for (const s of sections) {
      const inMode = s.modes.includes(api.mode);
      // the folder's list stays while a folder is open, also when none of its models opened
      const real = s.el.id === 'sec-workspace' || has;
      s.el.hidden = !real || !inMode || (!!s.visible && !s.visible());
      // what a new specimen of the module chosen would show: by its type, or (by what it holds) on an empty project
      s.ghost.hidden = real || !inMode || !(s.ofType ? s.ofType(api.moduleType()) : !s.visible || s.visible());
    }
    // data exports of the mode (figures and sections export from their own sections)
    foot.hidden = !has || api.mode === 'present';
  };
  const setOpen = (d: HTMLDetailsElement, open: boolean) => {
    if (d.open === open) return;
    d.dataset.auto = String(open);
    folding(d);
    d.open = open;
  };
  const shown = () => sections.filter((s) => !s.el.hidden && s.el instanceof HTMLDetailsElement).map((s) => s.el as HTMLDetailsElement);
  /** Bring the selected object's section and its inspector into view. */
  const focusSelection = () => {
    const target = selectionTarget(api);
    // the relation tool's first scar is picked in the relations section
    if (!target || api.relationPending()) return;
    const sec = shown().find((d) => d.id === `sec-${target[0]}`);
    if (!sec) return;
    setOpen(sec, true);
    requestAnimationFrame(() => {
      const part = sec.querySelector<HTMLElement>(target[1]);
      if (!part) return;
      const list = part.parentElement;
      if (list?.classList.contains('arrow-list')) revealInList(list, part);
      // only a sidebar that scrolls on its own (in the narrow layout that would scroll the 3D view away)
      if (el.scrollHeight <= el.clientHeight || !/auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      el.scrollTop += part.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    });
  };
  showMode();
  return {
    el,
    enter: () => {
      if (reducedMotion()) return;
      el.classList.remove('is-entering');
      // (once more from the start)
      void el.offsetWidth;
      el.classList.add('is-entering');
      clearTimeout(Number(el.dataset.enterTimer ?? 0));
      el.dataset.enterTimer = String(window.setTimeout(() => el.classList.remove('is-entering'), 300));
    },
    refresh: (kind) => {
      if (kind === 'symmetryProgress') {
        for (const s of sections) s.progress?.();
        return;
      }
      if (kind === 'figurePreview') {
        for (const s of sections) s.preview?.();
        return;
      }
      if (kind === 'sectionDrag') {
        for (const s of sections) s.dragged?.();
        return;
      }
      // a box that had the focus and is drawn anew keeps it (a press drawn anew is kept by keepPresses)
      keepFocus([el, display.el, config.el], () => {
        showMode();
        if (kind === 'mode') {
          for (const s of sections) s.refresh('figure');
          display.refresh('mode');
          return;
        }
        for (const s of sections) s.refresh(kind);
        display.refresh(kind);
        config.refresh(kind);
        showMode();
      });
      // only a new selection brings its section into view: a change to what is selected scrolls nothing
      if (kind === 'selection') focusSelection();
    },
    displayEl: display.el,
    configEl: config.el,
    configPill: config.pill,
    openCustomType: () => {
      const region = !!api.store.region(api.selection.id ?? '');
      (el.querySelector(api.fillInfo()?.current?.active ? '#pending-type-custom' : region ? '#region-type-custom' : '#curve-field-type-custom') as HTMLButtonElement | null)?.click();
    },
    focusTool: (tool) => {
      const target = TOOL_SECTIONS[tool];
      if (!target) return;
      for (const d of shown()) if (d.id !== 'sec-workspace') setOpen(d, d.id === `sec-${target}`);
    },
    openSection: (id, focus) => {
      const d = shown().find((x) => x.id === `sec-${id}`);
      if (!d) return;
      setOpen(d, true);
      const box = focus ? d.querySelector<HTMLElement>(focus) : null;
      if (box) focusIn(box);
    },
    sectionOpen: (id) => shown().some((d) => d.id === `sec-${id}` && d.open),
    focusSection: (id) => {
      for (const d of shown()) if (d.id !== 'sec-workspace') setOpen(d, d.id === `sec-${id}`);
      shown().find((d) => d.id === `sec-${id}`)?.scrollIntoView({ block: 'start' });
    },
  };
}
