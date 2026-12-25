/** The bytes of a PLY file's number types. */
const SIZES: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

interface PlyProperty {
  name: string;
  /** Of a value, or of a list's. */
  type: string;
  /** Of a list's length; null: no list. */
  count: string | null;
}

interface PlyElement {
  name: string;
  count: number;
  properties: PlyProperty[];
}

/** The lines of a PLY file's header, and where its data begin. */
function plyHeader(bytes: Uint8Array): { format: string; elements: PlyElement[]; end: number } | null {
  let end = 0, format = '', line = '';
  const elements: PlyElement[] = [];
  while (end < bytes.length) {
    const c = bytes[end++];
    if (c !== 10 && c !== 13) {
      line += String.fromCharCode(c);
      continue;
    }
    if (c === 13 && bytes[end] === 10) end++;
    const [word, ...rest] = line.trim().split(/\s+/);
    line = '';
    if (word === 'end_header') return { format, elements, end };
    if (word === 'format') format = rest[0];
    else if (word === 'element') elements.push({ name: rest[0], count: parseInt(rest[1], 10), properties: [] });
    else if (word === 'property') elements.at(-1)?.properties.push(rest[0] === 'list' ? { name: rest[3], type: rest[2], count: rest[1] } : { name: rest[1], type: rest[0], count: null });
  }
  return null;
}

/** The numbers of the data, one after the other. */
interface Numbers {
  whole: (type: string) => number;
  skip: (type: string, times: number) => void;
}

function binaryNumbers(bytes: Uint8Array, start: number, little: boolean): Numbers {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = start;
  return {
    whole: (type) => {
      const from = at, size = SIZES[type];
      at += size;
      const signed = !type.startsWith('u');
      if (size === 1) return signed ? view.getInt8(from) : view.getUint8(from);
      if (size === 2) return signed ? view.getInt16(from, little) : view.getUint16(from, little);
      return signed ? view.getInt32(from, little) : view.getUint32(from, little);
    },
    skip: (type, times) => void (at += SIZES[type] * times),
  };
}

function textNumbers(bytes: Uint8Array, start: number): Numbers {
  let at = start;
  const space = () => {
    while (at < bytes.length && bytes[at] <= 32) at++;
  };
  const word = () => {
    while (at < bytes.length && bytes[at] > 32) at++;
  };
  return {
    whole: () => {
      space();
      let n = 0;
      for (; bytes[at] >= 48 && bytes[at] <= 57; at++) n = 10 * n + bytes[at] - 48;
      word();
      return n;
    },
    skip: (_type, times) => {
      for (let i = 0; i < times; i++) {
        space();
        word();
      }
    },
  };
}

/** The faces with more than four corners, as triangles. */
export interface PlyPolygons {
  /** Corners by vertex: of each face a fan from its first corner, as the OBJ files' are. */
  index: Uint32Array;
  /** The faces have colours of their own. */
  colours: boolean;
}

/** The faces of a PLY file that three.js leaves out (it reads those of three and of four corners); null: there are none. */
export function plyPolygons(buffer: ArrayBuffer): PlyPolygons | null {
  const bytes = new Uint8Array(buffer);
  const header = plyHeader(bytes);
  const face = header?.elements.find((e) => e.name === 'face');
  if (!header || !face) return null;
  const next = header.format === 'ascii' ? textNumbers(bytes, header.end) : binaryNumbers(bytes, header.end, header.format === 'binary_little_endian');
  const index: number[] = [];
  for (const e of header.elements) {
    const own = e === face;
    // (nothing of the vertices is needed: all at once when each takes the same room)
    if (!own && e.properties.every((p) => p.count === null)) {
      for (const p of e.properties) next.skip(p.type, e.count);
      continue;
    }
    for (let i = 0; i < e.count; i++)
      for (const p of e.properties) {
        const n = p.count === null ? 1 : next.whole(p.count);
        if (!own || n <= 4 || !/^vertex_ind(ex|ices)$/.test(p.name)) {
          next.skip(p.type, n);
          continue;
        }
        const first = next.whole(p.type);
        let last = next.whole(p.type);
        for (let k = 2; k < n; k++) {
          const corner = next.whole(p.type);
          index.push(first, last, corner);
          last = corner;
        }
      }
    if (own) break;
  }
  return index.length ? { index: Uint32Array.from(index), colours: face.properties.some((p) => p.name === 'red') } : null;
}
