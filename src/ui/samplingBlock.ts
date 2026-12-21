import { removeSamplingValue, setSamplingSweep } from '../core/actions';
import { parsePct, SAMPLING_MAX_VALUES, sweepCount, SWEEP_MAX_VALUES, sweepValues } from '../compute/sampling';
import { fmtPct, fmtSampling, quantityUnit } from '../core/format';
import type { SamplingKind } from '../core/types';
import type { AppApi, SamplingInfo } from './appApi';
import { clear, h, icon, ICONS } from './dom';
import { t } from './i18n';
import { tip } from './tooltip';

/** The specimen's size, "S 22.8 mm", as a card says it once over its sampling distances. */
export class SizeText {
  readonly el: HTMLElement;

  constructor(
    private readonly api: AppApi,
    id: string,
  ) {
    this.el = h('span', { class: 'mono sampling-size', id });
    tip(this.el, t('sampling.size'));
    this.refresh();
  }

  refresh(): void {
    const S = this.api.specimenSizeS(), { unit } = this.api.store.state.specimen;
    const u = quantityUnit('length', unit);
    const text = `S ${fmtSampling(S, unit, 1)}${u && S !== null ? ` ${u}` : ''}`;
    if (this.el.textContent !== text) this.el.textContent = text;
  }
}

/**
 * The sampling distances of one kind of angle (the edge angles, EPA, the bulb angle): the distances there are as chips, a box for another,
 * what the one typed or shown comes to, and the sweep. Kept while its card is drawn anew, so that typing is not interrupted.
 */
export class SamplingBlock {
  readonly el: HTMLElement;
  private readonly size: SizeText | null;
  private readonly chips: HTMLElement;
  private readonly entry: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly info: HTMLElement;
  private readonly sweepOn: HTMLInputElement;
  private readonly sweepRow: HTMLElement;
  private readonly sweepBoxes: Record<'start' | 'end' | 'step', HTMLInputElement>;
  private readonly count: HTMLElement;
  private readonly sweepWarn: HTMLElement;

  /** `name`: whose distances, where a card has more than one block; the specimen's size is then the card's to say. */
  constructor(
    private readonly api: AppApi,
    private readonly kind: SamplingKind,
    name?: string,
  ) {
    const id = `sampling-${kind}`;
    const title = name ? `${name} · ${t('sampling.title')}` : t('sampling.title');
    this.size = name ? null : new SizeText(api, `${id}-size`);
    const shared = h('span', { class: 'sampling-shared', id: `${id}-shared`, role: 'img', 'aria-label': t('sampling.shared') }, icon(ICONS.folder));
    tip(shared, t('sampling.shared'));
    this.chips = h('span', { class: 'sampling-chips', id: `${id}-chips` });
    const typed = api.samplingTypedNow(kind);
    this.input = h('input', { class: 'ctl-input mono', type: 'text', inputmode: 'decimal', autocomplete: 'off', id: `${id}-input`, 'aria-label': title, value: typed === null ? '' : String(typed) }) as HTMLInputElement;
    this.input.addEventListener('input', () => {
      this.input.classList.remove('is-invalid');
      api.typeSampling(kind, parsePct(this.input.value));
      this.refresh();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    const add = h('button', { type: 'button', class: 'icon-btn sampling-add', id: `${id}-add`, 'aria-label': t('sampling.add'), onclick: () => this.add() }, icon(ICONS.plus));
    tip(add, t('sampling.add'));
    this.entry = h('span', { class: 'sampling-entry' }, this.input, h('span', { class: 'mono' }, '%'), add);
    this.info = h('div', { class: 'mono sampling-info', id: `${id}-info`, 'aria-live': 'polite' });
    // the sweep: for the export alone
    this.sweepOn = h('input', { type: 'checkbox', id: `${id}-sweep` }) as HTMLInputElement;
    this.sweepOn.addEventListener('change', () => setSamplingSweep(api.store, kind, { on: this.sweepOn.checked }));
    const box = (key: 'start' | 'end' | 'step') => {
      const el = h('input', { class: 'ctl-input mono', type: 'text', inputmode: 'decimal', autocomplete: 'off', id: `${id}-sweep-${key}`, 'aria-label': t(`sampling.sweep.${key}`) }) as HTMLInputElement;
      el.addEventListener('change', () => {
        const v = parsePct(el.value);
        if (v !== null) setSamplingSweep(api.store, kind, { [key]: v });
        el.value = String(api.store.state.sampling[kind].sweep[key]);
      });
      return el;
    };
    this.sweepBoxes = { start: box('start'), end: box('end'), step: box('step') };
    this.count = h('span', { class: 'mono sampling-count', id: `${id}-sweep-count` });
    this.sweepWarn = h('span', { class: 'mono sampling-info', id: `${id}-sweep-warn` });
    this.sweepRow = h('span', { class: 'sampling-sweep-range' }, this.sweepBoxes.start, '–', this.sweepBoxes.end, '%', h('span', { class: 'sampling-step' }, t('sampling.step')), this.sweepBoxes.step, '%', this.count);
    this.el = h(
      'div',
      { class: 'sampling', id, 'data-kind': kind },
      h('div', { class: 'sampling-head' }, h('span', { class: 'ctl-label' }, title), this.size?.el ?? null, shared),
      h('div', { class: 'sampling-row' }, this.chips, this.entry),
      this.info,
      h('div', { class: 'sampling-sweep' }, h('label', { class: 'ctl-check', for: `${id}-sweep` }, this.sweepOn, h('span', {}, t('sampling.sweep'))), this.sweepRow),
      this.sweepWarn,
    );
    this.refresh();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    const key = e.key.toLowerCase();
    if (e.key === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      e.stopPropagation();
      this.add();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!this.input.value) this.input.blur();
      this.empty();
    } else if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y') && !this.input.value) {
      // nothing typed to undo: the distances are
      e.preventDefault();
      e.stopPropagation();
      if (key === 'y' || e.shiftKey) this.api.store.history.redo();
      else this.api.store.history.undo();
    }
  }

  /** The distance typed is added (one there already is shown). */
  private add(): void {
    const v = parsePct(this.input.value);
    if (v === null) {
      this.input.classList.toggle('is-invalid', this.input.value.trim() !== '');
      return;
    }
    this.input.value = '';
    this.api.addSampling(this.kind, v);
  }

  private empty(): void {
    this.input.value = '';
    this.input.classList.remove('is-invalid');
    this.api.typeSampling(this.kind, null);
    this.refresh();
  }

  /** What is wrong with a distance here. */
  private warnings(x: SamplingInfo): string[] {
    const beyond = this.kind === 'edge' ? t(x.beyond === 1 ? 'sampling.beyond.one' : 'sampling.beyond.n', { n: x.beyond }) : t('sampling.beyond.this');
    return [...(x.coarse ? [t('sampling.coarse')] : []), ...(x.beyond ? [beyond] : [])];
  }

  /** "10 % = 2.28 mm". */
  private length(pct: number, x: SamplingInfo): string {
    const u = quantityUnit('length', this.api.store.state.specimen.unit);
    return `${fmtPct(pct)} = ${fmtSampling(x.distance, this.api.store.state.specimen.unit)}${u ? ` ${u}` : ''}`;
  }

  refresh(): void {
    const { api, kind } = this;
    const st = api.store.state;
    const { values, sweep } = st.sampling[kind];
    this.size?.refresh();
    const typed = api.samplingTypedNow(kind);
    const shown = typed === null ? api.samplingPick(kind) : null;
    // let go from elsewhere (another mode or model)
    if (typed === null && document.activeElement !== this.input && !this.input.classList.contains('is-invalid')) this.input.value = '';

    const warn = (text: string) => h('span', { class: 'sampling-warn' }, `⚠ ${text}`);
    const focused = this.chips.contains(document.activeElement) ? (document.activeElement as HTMLElement).id : '';
    clear(this.chips);
    for (const v of values) {
      const x = api.samplingInfo(kind, v), why = this.warnings(x);
      const pick = h('button', { type: 'button', class: 'sampling-pick mono', id: `sampling-${kind}-pick-${v}`, 'aria-pressed': String(v === shown), onclick: () => this.pick(v) }, fmtPct(v), why.length ? h('span', { class: 'sampling-warn', 'aria-hidden': 'true' }, '⚠') : null);
      if (why.length) tip(pick, [this.length(v, x), ...why].join(' · '));
      const del = h('button', { type: 'button', class: 'sampling-del', id: `sampling-${kind}-del-${v}`, 'aria-label': t('sampling.remove', { v: fmtPct(v) }), onclick: () => removeSamplingValue(api.store, kind, v) }, '×');
      this.chips.append(h('span', { class: `sampling-chip${v === shown ? ' is-on' : ''}${why.length ? ' has-warning' : ''}`, 'data-pct': v }, pick, del));
    }
    if (focused) document.getElementById(focused)?.focus();
    this.entry.hidden = values.length >= SAMPLING_MAX_VALUES;

    clear(this.info);
    const about = typed ?? shown;
    if (about !== null) {
      const x = api.samplingInfo(kind, about);
      if (x.distance !== null) this.info.append(h('span', { id: `sampling-${kind}-length` }, this.length(about, x)), ...this.warnings(x).map(warn));
    }
    if (api.meshOpen()) this.info.append(warn(t('sampling.open')));
    this.info.hidden = !this.info.childElementCount;

    this.sweepOn.checked = sweep.on;
    this.sweepRow.hidden = !sweep.on;
    const n = sweepCount(sweep);
    this.sweepRow.classList.toggle('is-over', n > SWEEP_MAX_VALUES);
    for (const k of ['start', 'end', 'step'] as const) if (document.activeElement !== this.sweepBoxes[k]) this.sweepBoxes[k].value = String(sweep[k]);
    this.count.textContent = t(n === 1 ? 'sampling.count.one' : 'sampling.count.n', { n });
    clear(this.sweepWarn);
    const run = sweepValues(sweep);
    if (run.length) {
      const first = api.samplingInfo(kind, run[0]), last = api.samplingInfo(kind, run[run.length - 1]);
      const said = [...(first.coarse ? [{ v: run[0], x: first, text: t('sampling.coarse') }] : []), ...(last.beyond ? [{ v: run[run.length - 1], x: last, text: this.warnings({ ...last, coarse: false })[0] }] : [])];
      for (const s of said) {
        const el = warn(`${fmtPct(s.v)} ${s.text}`);
        tip(el, this.length(s.v, s.x));
        this.sweepWarn.append(el);
      }
    }
    this.sweepWarn.hidden = !this.sweepWarn.childElementCount;
  }

  private pick(v: number): void {
    // what is being typed gives way to the one picked
    if (this.api.samplingTypedNow(this.kind) !== null) this.empty();
    this.api.pickSampling(this.kind, v);
  }
}
