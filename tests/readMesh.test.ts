import { describe, expect, it } from 'vitest';
import { autoMeasurements, hasInvalidVertex, surfaceMeasures, wholeReasons } from '../src/compute/measure';
import type { Vec3 } from '../src/core/types';
import { buildLoadedMesh, MeshLoadError, type RawMesh } from '../src/io/loadMesh';
import { centredMesh, COARSE_COORDINATES, coordinateStep, parseMeshBuffer } from '../src/io/readMesh';
import { box, sphere, type Mesh } from './meshes';

const raw = (m: Mesh, at: Vec3 = [0, 0, 0]): RawMesh => ({ positions: Float32Array.from(m.positions, (v, i) => v + at[i % 3]), index: m.index, colors: null, fileName: 'm.ply', format: 'ply', fileSize: 0, sha256: 'x' });
const measured = (m: { positions: ArrayLike<number>; index: ArrayLike<number> }) => surfaceMeasures(m.positions, m.index);
const codeOf = (f: () => unknown): string | null => {
  try {
    f();
  } catch (e) {
    return e instanceof MeshLoadError ? e.code : String(e);
  }
  return null;
};

describe('coordinates too large for 32 bits', () => {
  // a sphere whose mean edge is 1, far from the origin along all three axes; between 2^17 and 2^18 the coordinates go in steps of 1/64
  const unit = sphere(1, 5);
  const edge = measured(unit).meanEdge;
  const ball = (r: number): Mesh => ({ positions: unit.positions.map((v) => v * r), index: unit.index });
  const FAR = 2 ** 17 + 2 ** 14, STEP = 1 / 64;
  /** The sphere with sides so many times shorter than a step is long, and how much too large its area is there. */
  const at = (share: number) => {
    const m = ball(STEP / share / edge);
    const far = centredMesh(raw(m, [FAR, FAR, FAR]));
    const near = measured(m), there = measured(far);
    return { far, area: there.surfaceArea / near.surfaceArea - 1, volume: there.volume! / near.volume! - 1 };
  };

  it('at the limit the area of a sphere is 0.1 % too large, its volume is not', () => {
    const x = at(COARSE_COORDINATES);
    expect(coordinateStep(x.far.positions, x.far.index, FAR + 100)).toBeCloseTo(COARSE_COORDINATES, 3);
    expect(x.area).toBeGreaterThan(0.0009);
    expect(x.area).toBeLessThan(0.0012);
    expect(Math.abs(x.volume)).toBeLessThan(0.0002);
  });

  it('the area grows with the square of the step', () => {
    for (const share of [0.02, 0.04, 0.16, 0.32]) expect(at(share).area, `${share}`).toBeCloseTo(share ** 2 / 6, 2 - Math.round(Math.log10(share)));
  });

  it('says so beyond the limit only', () => {
    expect(at(0.9 * COARSE_COORDINATES).far.coarse).toBe(false);
    expect(at(1.1 * COARSE_COORDINATES).far.coarse).toBe(true);
    // a scan in millimetres near the origin, and one in metres a little way from it
    const scan = sphere(50, 6);
    expect(buildLoadedMesh(raw(scan)).coarse).toBe(false);
    expect(buildLoadedMesh(raw(scan, [500, -800, 1200])).coarse).toBe(false);
    expect(buildLoadedMesh(raw({ positions: scan.positions.map((v) => v / 1000), index: scan.index }, [1, 1, 1])).coarse).toBe(false);
    // on a national grid
    expect(buildLoadedMesh(raw({ positions: scan.positions.map((v) => v / 1000), index: scan.index }, [500, 4000, 30])).coarse).toBe(true);
  });

  it('a mesh with nothing left of it is told from one without triangles', () => {
    const far = parseMeshBuffer('m.stl', 0, stl(sphere(0.5, 2), { at: [1e8, 1e8, 1e8] }), 'x');
    expect(codeOf(() => centredMesh(far))).toBe('coarse');
    expect(codeOf(() => centredMesh({ ...raw(sphere(50, 2)), index: new Uint32Array(0) }))).toBe('empty');
    expect(codeOf(() => centredMesh({ ...raw(sphere(50, 2)), index: Uint32Array.of(0, 0, 1, 2, 2, 2) }))).toBe('empty');
  });
});

/** A binary STL file. */
function stl(m: Mesh, { at = [0, 0, 0] as Vec3, header = '', tail = 0 } = {}): ArrayBuffer {
  const nt = m.index.length / 3;
  const buffer = new ArrayBuffer(84 + 50 * nt + tail);
  const view = new DataView(buffer);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, nt, true);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) view.setFloat32(84 + 50 * t + 12 + 12 * k + 4 * c, m.positions[3 * m.index[3 * t + k] + c] + at[c], true);
  for (let i = 0; i < tail; i++) view.setUint8(84 + 50 * nt + i, 7);
  return buffer;
}

describe('STL files', () => {
  const m = box([10, 20, 30], 3);
  const read = (buffer: ArrayBuffer) => measured(parseMeshBuffer('m.stl', buffer.byteLength, buffer, 'x'));

  it('a binary one with some bytes more at its end, whatever its first line says', () => {
    for (const header of ['', 'solid exported by a scanner']) for (const tail of [0, 1, 2, 50, 512]) {
      const x = read(stl(m, { header, tail }));
      expect(x.volume, `${header} ${tail}`).toBeCloseTo(6000, 3);
      expect(x.surfaceArea).toBeCloseTo(2200, 3);
    }
  });

  it('a text as ever', () => {
    const P = (v: number) => `vertex ${m.positions[3 * v]} ${m.positions[3 * v + 1]} ${m.positions[3 * v + 2]}`;
    const facets = Array.from({ length: m.index.length / 3 }, (_, t) => `facet normal 0 0 0\nouter loop\n${[0, 1, 2].map((k) => P(m.index[3 * t + k])).join('\n')}\nendloop\nendfacet`);
    const text = `solid a name long enough for the number of triangles of a binary file to lie within it, that is to say here\n${facets.join('\n')}\nendsolid\n`;
    expect(read(new TextEncoder().encode(text).buffer as ArrayBuffer).volume).toBeCloseTo(6000, 3);
  });
});

/** A PLY file with faces of any number of corners: text, or binary of either byte order. */
function ply(verts: readonly Vec3[], faces: ReadonlyArray<readonly number[]>, format: 'ascii' | 'little' | 'big', more: { colours?: boolean; texcoord?: boolean; before?: boolean } = {}): ArrayBuffer {
  const lines = [
    'ply',
    `format ${format === 'ascii' ? 'ascii' : `binary_${format}_endian`} 1.0`,
    'comment element face 3',
    `element vertex ${verts.length}`,
    'property float x',
    'property float y',
    'property float z',
    ...(more.before ? ['element strip 2', 'property list uchar short parts', 'property double weight'] : []),
    `element face ${faces.length}`,
    ...(more.colours ? ['property uchar red', 'property uchar green', 'property uchar blue'] : []),
    'property list uchar int vertex_indices',
    ...(more.texcoord ? ['property list uchar float texcoord'] : []),
    'end_header',
  ];
  const data: Array<[type: 'uchar' | 'short' | 'int' | 'float' | 'double', value: number]> = [];
  const row: number[] = [];
  const put = (type: (typeof data)[number][0], value: number) => data.push([type, value]);
  const end = () => row.push(data.length);
  for (const v of verts) {
    for (const x of v) put('float', x);
    end();
  }
  if (more.before)
    for (const parts of [[5, -4, 3, 2, 1, 0], [7]]) {
      put('uchar', parts.length);
      for (const x of parts) put('short', x);
      put('double', 0.5);
      end();
    }
  faces.forEach((f, i) => {
    if (more.colours) for (const c of [10 * i, 20, 30]) put('uchar', c);
    put('uchar', f.length);
    for (const v of f) put('int', v);
    if (more.texcoord) {
      put('uchar', 2 * f.length);
      for (let k = 0; k < 2 * f.length; k++) put('float', k / 100);
    }
    end();
  });
  const head = new TextEncoder().encode(`${lines.join('\n')}\n`);
  if (format === 'ascii') {
    let from = 0;
    const text = row.map((to) => {
      const line = data.slice(from, to).map(([, v]) => String(v)).join(' ');
      from = to;
      return line;
    });
    return new TextEncoder().encode(`${lines.join('\n')}\n${text.join('\n')}\n`).buffer as ArrayBuffer;
  }
  const SIZE = { uchar: 1, short: 2, int: 4, float: 4, double: 8 };
  const buffer = new ArrayBuffer(head.length + data.reduce((s, [t]) => s + SIZE[t], 0));
  new Uint8Array(buffer).set(head);
  const view = new DataView(buffer), le = format === 'little';
  let at = head.length;
  for (const [t, v] of data) {
    if (t === 'uchar') view.setUint8(at, v);
    else if (t === 'short') view.setInt16(at, v, le);
    else if (t === 'int') view.setInt32(at, v, le);
    else if (t === 'float') view.setFloat32(at, v, le);
    else view.setFloat64(at, v, le);
    at += SIZE[t];
  }
  return buffer;
}

describe('PLY files with faces of more than four corners', () => {
  // a six-sided prism: its ends of six corners, its sides of four, one of them as two triangles
  const A = 10, H = 7;
  const verts: Vec3[] = [0, H].flatMap((z) => Array.from({ length: 6 }, (_, i): Vec3 => [A * Math.cos((i * Math.PI) / 3), A * Math.sin((i * Math.PI) / 3), z]));
  const sides = Array.from({ length: 6 }, (_, i) => [i, (i + 1) % 6, 6 + ((i + 1) % 6), 6 + i]);
  const prism = [[5, 4, 3, 2, 1, 0], ...sides.slice(0, 5), [sides[5][0], sides[5][1], sides[5][2]], [sides[5][0], sides[5][2], sides[5][3]], [6, 7, 8, 9, 10, 11]];
  const END = (3 * Math.sqrt(3) * A * A) / 2;
  const read = (buffer: ArrayBuffer) => {
    const m = parseMeshBuffer('m.ply', buffer.byteLength, buffer, 'x');
    return { ...measured(m), vertices: m.positions.length / 3, faces: m.index.length / 3 };
  };

  for (const format of ['ascii', 'little', 'big'] as const)
    it(`a prism, its ends of six corners: whole (${format})`, () => {
      for (const more of [{}, { colours: true }, { texcoord: true }, { before: true }, { colours: true, texcoord: true, before: true }]) {
        const x = read(ply(verts, prism, format, more));
        expect(x.topology.closed, JSON.stringify(more)).toBe(true);
        expect(x.faces).toBe(5 * 2 + 2 + 2 * 4);
        expect(x.vertices).toBe(12);
        expect(x.volume).toBeCloseTo(END * H, 2);
        expect(x.surfaceArea).toBeCloseTo(2 * END + 6 * A * H, 2);
      }
    });

  it('a dodecahedron: no face of three or four corners at all', () => {
    const g = (1 + Math.sqrt(5)) / 2, s = [-1, 1];
    const corners: Vec3[] = [
      ...s.flatMap((x) => s.flatMap((y) => s.map((z): Vec3 => [x, y, z]))),
      ...s.flatMap((a) => s.flatMap((b): Vec3[] => [[0, a / g, b * g], [a / g, b * g, 0], [b * g, 0, a / g]])),
    ];
    // a face round each of the twelve directions of an icosahedron's corners, its own corners in turn about it
    const faces = s.flatMap((a) => s.flatMap((b): Vec3[] => [[a, 0, b * g], [b * g, a, 0], [0, b * g, a]])).map((n) => {
      const d = corners.map((c) => c[0] * n[0] + c[1] * n[1] + c[2] * n[2]);
      const of = corners.flatMap((_, i) => (d[i] > Math.max(...d) - 1e-6 ? [i] : []));
      const l = Math.hypot(...n), u = corners[of[0]].map((v, k) => v - (n[k] * d[of[0]]) / l ** 2) as Vec3;
      const w: Vec3 = [(n[1] * u[2] - n[2] * u[1]) / l, (n[2] * u[0] - n[0] * u[2]) / l, (n[0] * u[1] - n[1] * u[0]) / l];
      const angle = (i: number) => Math.atan2(corners[i][0] * w[0] + corners[i][1] * w[1] + corners[i][2] * w[2], corners[i][0] * u[0] + corners[i][1] * u[1] + corners[i][2] * u[2]);
      return of.sort((i, j) => angle(i) - angle(j));
    });
    expect(faces.map((f) => f.length)).toEqual(Array(12).fill(5));
    const side = 2 / g;
    for (const format of ['ascii', 'little', 'big'] as const) {
      const x = read(ply(corners, faces, format));
      expect(x.topology.closed).toBe(true);
      expect(x.volume).toBeCloseTo(((15 + 7 * Math.sqrt(5)) / 4) * side ** 3, 4);
      expect(x.surfaceArea).toBeCloseTo(3 * Math.sqrt(25 + 10 * Math.sqrt(5)) * side ** 2, 4);
    }
  });

  it('one of triangles and quads as ever; a cloud of points is said to be one', () => {
    const quads = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const cube: Vec3[] = [0, 2].flatMap((z): Vec3[] => [[0, 0, z], [2, 0, z], [2, 2, z], [0, 2, z]]);
    for (const format of ['ascii', 'little', 'big'] as const) expect(read(ply(cube, quads, format))).toMatchObject({ faces: 12, vertices: 8, volume: expect.closeTo(8, 9), surfaceArea: 24 });
    expect(codeOf(() => read(ply(cube, [], 'little')))).toBe('pointcloud');
  });
});

describe('why the area and the volume are empty', () => {
  const auto = (m: Mesh) => autoMeasurements(m.positions, measured(m)).auto;

  it('a vertex with an invalid coordinate: both, and that is what is said', () => {
    const verts: Vec3[] = [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 2], [2, 0, 2], [2, 2, 2], [0, 2, 2]];
    const quads = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    verts[6] = [2, NaN, 2];
    const m = parseMeshBuffer('m.ply', 0, ply(verts, quads, 'little'), 'x');
    const x = auto(centredMesh(m));
    expect(x).toMatchObject({ surfaceArea: NaN, volume: NaN, sizeS: null, closed: true });
    expect(hasInvalidVertex(x)).toBe(true);
    expect(wholeReasons(x)).toEqual({ area: 'invalidVertex', volume: 'invalidVertex' });
  });

  it('an open mesh: the volume; a closed one: neither', () => {
    expect(wholeReasons(auto(box([1, 2, 3], 2, ['+x'])))).toEqual({ area: null, volume: 'notClosed' });
    expect(wholeReasons(auto(box([1, 2, 3], 2)))).toEqual({ area: null, volume: null });
    expect(hasInvalidVertex(null)).toBe(false);
  });
});
