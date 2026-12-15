import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * A lighter model for the figure's preview (never for an exported figure or a measurement): models of more than ABOVE faces
 * are drawn there with at most FACES, by vertex clustering (Rossignac & Borrel 1993).
 */
export const PREVIEW_SIMPLIFY = { ABOVE: 500_000, FACES: 300_000 } as const;

/** Faces of a clustered surface per (area / cell side²): what the first cell size is guessed from. */
const FACES_PER_CELL_AREA = 2.7;

/** A lighter mesh on the vertices of the one it was made from: its triangles, and for each the triangle it came from. */
export interface SimplifiedMesh {
  index: Uint32Array;
  source: Uint32Array;
}

/** Open addressing: where to look for a key next. */
const mix = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** The vertices by cubic cell of side `h`: each vertex's cell, and of each cell the vertex nearest its centre. */
function* clusterSteps(positions: ArrayLike<number>, lo: readonly number[], h: number): Steps<{ cellOf: Uint32Array; vertexOf: Uint32Array }> {
  const n = Math.floor(positions.length / 3);
  const cellOf = new Uint32Array(n);
  let size = 1 << 16;
  let table = new Int32Array(size).fill(-1);
  let cells = 0;
  // by cell: its place in the grid, the vertex kept and how far that is from the centre
  let place = new Int32Array(3 * (size / 2));
  let vertexOf = new Uint32Array(size / 2);
  let near = new Float32Array(size / 2);
  const hash = (x: number, y: number, z: number) => mix(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791));
  for (let v = 0; v < n; v++) {
    if (v % YIELD_EVERY === 0) yield;
    const px = (positions[3 * v] - lo[0]) / h, py = (positions[3 * v + 1] - lo[1]) / h, pz = (positions[3 * v + 2] - lo[2]) / h;
    const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
    const dx = px - x - 0.5, dy = py - y - 0.5, dz = pz - z - 0.5;
    const d = dx * dx + dy * dy + dz * dz;
    let at = hash(x, y, z) & (size - 1);
    let c: number;
    while ((c = table[at]) !== -1 && (place[3 * c] !== x || place[3 * c + 1] !== y || place[3 * c + 2] !== z)) at = (at + 1) & (size - 1);
    if (c !== -1) {
      cellOf[v] = c;
      if (d < near[c]) {
        near[c] = d;
        vertexOf[c] = v;
      }
      continue;
    }
    c = cells++;
    table[at] = c;
    place[3 * c] = x;
    place[3 * c + 1] = y;
    place[3 * c + 2] = z;
    vertexOf[c] = v;
    near[c] = d;
    cellOf[v] = c;
    if (cells < size / 2) continue;
    // half full: twice the room
    size *= 2;
    table = new Int32Array(size).fill(-1);
    const wider = <T extends Int32Array | Uint32Array | Float32Array>(a: T, b: T): T => (b.set(a), b);
    place = wider(place, new Int32Array(3 * (size / 2)));
    vertexOf = wider(vertexOf, new Uint32Array(size / 2));
    near = wider(near, new Float32Array(size / 2));
    for (let k = 0; k < cells; k++) {
      let i = hash(place[3 * k], place[3 * k + 1], place[3 * k + 2]) & (size - 1);
      while (table[i] !== -1) i = (i + 1) & (size - 1);
      table[i] = k;
    }
  }
  return { cellOf, vertexOf: vertexOf.subarray(0, cells) };
}

/**
 * Simplify a mesh to at most `faces` triangles: the vertices are put into cubic cells, each cell keeps one of its vertices
 * (the nearest its centre), and the triangles whose corners fall into three cells stay, each trio of cells once. The result
 * is on the original vertices, so that their normals and colours go with it. The cell grows until the triangles are few
 * enough. A mesh that is small enough already keeps all its triangles.
 */
export function* simplifySteps(positions: ArrayLike<number>, index: ArrayLike<number>, faces: number): Steps<SimplifiedMesh> {
  const n = Math.floor(index.length / 3);
  if (n <= faces) return { index: Uint32Array.from(index), source: Uint32Array.from({ length: n }, (_, f) => f) };
  const lo = [Infinity, Infinity, Infinity];
  for (let i = 0; i < positions.length; i++) {
    if (i % YIELD_EVERY === 0) yield;
    if (positions[i] < lo[i % 3]) lo[i % 3] = positions[i];
  }
  let area = 0;
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  // (a surface without area: every vertex in one cell)
  let h = Math.sqrt((FACES_PER_CELL_AREA * area) / faces) || 1;
  const out = new Uint32Array(3 * faces);
  const source = new Uint32Array(faces);
  let size = 1024;
  while (size < 2 * faces) size *= 2;
  const table = new Int32Array(size);
  const trio = new Uint32Array(3 * faces);
  for (;;) {
    const { cellOf, vertexOf } = yield* clusterSteps(positions, lo, h);
    table.fill(-1);
    let count = 0;
    let f = 0;
    for (; f < n; f++) {
      if (f % YIELD_EVERY === 0) yield;
      const a = cellOf[index[3 * f]], b = cellOf[index[3 * f + 1]], c = cellOf[index[3 * f + 2]];
      if (a === b || b === c || c === a) continue;
      // the trio in order, whichever way round it was drawn
      const p = Math.min(a, b, c), r = Math.max(a, b, c), q = a + b + c - p - r;
      let at = mix(Math.imul(p, 73856093) ^ Math.imul(q, 19349663) ^ Math.imul(r, 83492791)) & (size - 1);
      let k: number;
      while ((k = table[at]) !== -1 && (trio[3 * k] !== p || trio[3 * k + 1] !== q || trio[3 * k + 2] !== r)) at = (at + 1) & (size - 1);
      if (k !== -1) continue;
      if (count === faces) break;
      table[at] = count;
      trio[3 * count] = p;
      trio[3 * count + 1] = q;
      trio[3 * count + 2] = r;
      out[3 * count] = vertexOf[a];
      out[3 * count + 1] = vertexOf[b];
      out[3 * count + 2] = vertexOf[c];
      source[count++] = f;
    }
    if (f === n) return { index: out.slice(0, 3 * count), source: source.slice(0, count) };
    // too many: larger cells, by how many there would have been
    h *= 1.05 * Math.sqrt(n / f);
  }
}

export const simplify = (positions: ArrayLike<number>, index: ArrayLike<number>, faces: number): SimplifiedMesh => runSync(simplifySteps(positions, index, faces));
