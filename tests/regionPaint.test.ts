import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { trianglesOfPiecesSteps } from '../src/compute/regions';
import { runSync } from '../src/compute/steps';
import { RegionLayer, type RegionPaint } from '../src/render/regionLayer';

/** Eight triangles in a row, of three pieces. */
const INDEX = Uint32Array.from({ length: 24 }, (_, i) => i);
const PIECES = Uint32Array.of(2, 0, 0, 1, 2, 2, 0, 1);
const of = (...triangles: number[]) => triangles.flatMap((t) => [3 * t, 3 * t + 1, 3 * t + 2]);

describe('the triangles of the pieces', () => {
  it('each piece has its own, in the order of the mesh', () => {
    const all = runSync(trianglesOfPiecesSteps(INDEX, PIECES, [0, 1, 2]));
    expect([...all].map(([c, l]) => [c, [...l]])).toEqual([[0, of(1, 2, 6)], [1, of(3, 7)], [2, of(0, 4, 5)]]);
  });

  it('those asked for alone, one without any with none', () => {
    const some = runSync(trianglesOfPiecesSteps(INDEX, PIECES, [2, 5]));
    expect([...some].map(([c, l]) => [c, [...l]])).toEqual([[2, of(0, 4, 5)], [5, []]]);
    expect(runSync(trianglesOfPiecesSteps(INDEX, PIECES, [])).size).toBe(0);
  });
});

describe('the pieces painted', () => {
  const scan = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 72 }, (_, i) => (i * 7) % 11), 3));
    g.setIndex(new THREE.BufferAttribute(INDEX, 1));
    return g;
  };
  const paint = (component: number, color = '#ff0000', selected = false): RegionPaint => ({ component, color, selected });
  const drawn = (l: RegionLayer) => l.group.children.map((m) => m as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
  const triangles = (m: THREE.Mesh) => [...m.geometry.index!.array];

  it('keep their triangles while the surface is parted as it was: only the colour is another', () => {
    const g = scan(), layer = new RegionLayer(new THREE.Group());
    layer.sync(g, PIECES, [paint(2), paint(0)], [0, 0, 0]);
    const before = drawn(layer);
    expect(before.map(triangles)).toEqual([of(1, 2, 6), of(0, 4, 5)]);
    const shapes = before.map((m) => m.geometry), colours = before.map((m) => m.material.color.getHex());
    let dropped = 0;
    shapes[1].addEventListener('dispose', () => dropped++);
    // another selected, one more painted: always in the order of the pieces
    layer.sync(g, PIECES, [paint(0, '#ff0000', true), paint(1), paint(2)], [0, 0, 0]);
    const after = drawn(layer);
    expect(after.map(triangles)).toEqual([of(1, 2, 6), of(3, 7), of(0, 4, 5)]);
    expect([after[0].geometry, after[2].geometry]).toEqual([shapes[0], shapes[1]]);
    expect(after[0].geometry).toBe(shapes[0]);
    expect(after[2].geometry).toBe(shapes[1]);
    expect(after[0].material.color.getHex()).not.toBe(colours[0]);
    expect(after[2].material.color.getHex()).toBe(colours[1]);
    expect(dropped).toBe(0);
    // no longer painted: let go
    layer.sync(g, PIECES, [paint(0)], [0, 0, 0]);
    expect(drawn(layer).map((m) => m.geometry)).toEqual([shapes[0]]);
    expect(dropped).toBe(1);
  });

  it('are made anew when it is parted otherwise, or another model is there', () => {
    const g = scan(), layer = new RegionLayer(new THREE.Group());
    layer.sync(g, PIECES, [paint(0)], [0, 0, 0]);
    const first = drawn(layer)[0].geometry, other = PIECES.map((c) => (c === 2 ? 0 : c));
    layer.sync(g, other, [paint(0)], [0, 0, 0]);
    expect(drawn(layer).map(triangles)).toEqual([of(0, 1, 2, 4, 5, 6)]);
    layer.sync(scan(), other, [paint(0)], [0, 0, 0]);
    expect(drawn(layer)[0].geometry).not.toBe(first);
    layer.sync(g, other, [], [0, 0, 0]);
    expect(drawn(layer)).toEqual([]);
  });

  it('take the triangles made ready for them', () => {
    const g = scan(), layer = new RegionLayer(new THREE.Group()), ready = runSync(trianglesOfPiecesSteps(INDEX, PIECES, [0, 1, 2]));
    layer.sync(g, PIECES, [paint(1)], [0, 0, 0], ready);
    expect(drawn(layer)[0].geometry.index!.array).toBe(ready.get(1));
  });

  it('are drawn in the lighter model’s triangles that came from them, and in their own again', () => {
    const g = scan(), layer = new RegionLayer(new THREE.Group());
    layer.sync(g, PIECES, [paint(0), paint(2)], [0, 0, 0]);
    const light = { index: Uint32Array.of(9, 10, 11, 12, 13, 14), source: Uint32Array.of(1, 4) } as never;
    layer.useLight(light);
    expect(drawn(layer).map(triangles)).toEqual([[9, 10, 11], [12, 13, 14]]);
    // (its own again as soon as it is painted anew)
    layer.sync(g, PIECES, [paint(0, '#00ff00'), paint(2)], [0, 0, 0]);
    expect(drawn(layer).map(triangles)).toEqual([of(1, 2, 6), of(0, 4, 5)]);
    layer.useLight(light);
    layer.useLight(null);
    expect(drawn(layer).map(triangles)).toEqual([of(1, 2, 6), of(0, 4, 5)]);
  });
});
