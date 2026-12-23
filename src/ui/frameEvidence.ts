import type { FrameAxes } from '../core/frame';
import { evidenceAlong, type FrameEvidence } from '../compute/normalFrame';

/** Along which axes, and what was found (null: the model has no surface). */
interface Known {
  axes: FrameAxes;
  evidence: FrameEvidence | null;
}

/** A frame being turned by a slider is not worked out at every step: only once it has stood still this long. */
const PAUSE_MS = 150;
const KEPT = 12;

/**
 * What tells the open model's two faces and two ends apart along its specimen frame (`compute/normalFrame.ts`), for the cards that show
 * it. Worked out once for a frame and kept while the model stays: the frame turned over or upside down is known from it.
 */
export class FrameEvidences {
  private model: unknown = null;
  private known: Known[] = [];
  private timer = 0;
  private wanted: FrameAxes | null = null;
  /** What was shown last, while another frame's is being worked out. */
  private last: FrameEvidence | null = null;

  constructor(
    private readonly work: (axes: FrameAxes) => Promise<FrameEvidence | null>,
    private readonly done: () => void,
  ) {}

  /** The open model: nothing is known of another one. */
  for(model: unknown): this {
    if (model !== this.model) {
      clearTimeout(this.timer);
      Object.assign(this, { model, known: [], wanted: null, last: null });
    }
    return this;
  }

  add(axes: FrameAxes, evidence: FrameEvidence | null): void {
    this.known = [{ axes, evidence }, ...this.known].slice(0, KEPT);
  }

  /** `pending`: not worked out yet; the evidence is then the last one shown (null: none). */
  of(axes: FrameAxes): { evidence: FrameEvidence | null; pending: boolean } {
    for (const k of this.known) {
      const e = k.evidence && evidenceAlong(k.axes, k.evidence, axes);
      if (e) return { evidence: (this.last = e), pending: false };
      if (!k.evidence) return { evidence: null, pending: false };
    }
    this.want(axes);
    return { evidence: this.last, pending: true };
  }

  private want(axes: FrameAxes): void {
    const same = (['x', 'y', 'z'] as const).every((k) => this.wanted?.[k].every((v, i) => v === axes[k][i]));
    if (same) return;
    this.wanted = axes;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      void this.work(axes).then((evidence) => {
        // (another frame is wanted by now, or another model is open)
        if (this.wanted !== axes) return;
        this.wanted = null;
        this.add(axes, evidence);
        this.done();
      });
    }, PAUSE_MS);
  }
}
