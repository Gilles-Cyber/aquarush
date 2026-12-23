// Bâtiments et constructions propres à chaque lieu : port, monde futuriste, îles tropicales, océan sauvage.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapDef, Mode } from './maps.ts';
import { groundHeight } from './terrain.ts';
import { TRACK, TRACK_LENGTH, at, headingOf } from './track.ts';
import { paint } from './world.ts';

type G = THREE.BufferGeometry;
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): G => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (a: number, b: number, h: number, n: number, x = 0, y = 0, z = 0): G => new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z);
const bare = (g: G) => (g.index ? g.toNonIndexed() : g);
export const join = (parts: [G, number][]) => mergeGeometries(parts.map(([g, c]) => { const n = paint(bare(g), c); for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'color'].includes(k)) n.deleteAttribute(k); return n; }))!;
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
export const clearOf = (x: number, z: number, r: number) => TRACK.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > r * r);
const solid = () => new THREE.MeshLambertMaterial({ vertexColors: true });

interface Spot { x: number; y: number; z: number; a?: number; s?: [number, number, number]; c?: number }
export function many(g: G, m: THREE.Material, spots: Spot[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(g, m, spots.length), o = new THREE.Object3D(), c = new THREE.Color();
  spots.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.a ?? 0, 0); o.scale.set(...(p.s ?? [1, 1, 1])); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); if (p.c !== undefined) mesh.setColorAt(i, c.set(p.c)); });
  mesh.computeBoundingSphere();
  return mesh;
}
function drawn(w: number, h: number, f: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** Façade vitrée qui reflète le ciel. */
function glass(H: number, tint: string, lit: string) {
  const map = drawn(64, 128, (g) => {
    g.fillStyle = '#dfe9f1'; g.fillRect(0, 0, 64, 128);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { g.globalAlpha = 0.78 + Math.random() * 0.22; g.fillStyle = Math.random() < 0.1 ? lit : tint; g.fillRect(i * 8 + 1, j * 8 + 1.5, 6, 6); }
  });
  map.repeat.set(2, H / 34);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.16, metalness: 0.55 });
}

// ------------------------------------------------------------------ Port moderne
/** Portique de quai : la flèche avance au-dessus de l'eau (+Z). */
function crane(color: number): G {
  const p: [G, number][] = [], W = 0xf2f5f7;
  for (const x of [-8, 8]) for (const z of [-9, 5]) p.push([box(1.5, 34, 1.5, x, 17, z), color], [box(2.4, 1.6, 3.4, x, 0.8, z), 0x2a3038]);
  for (const x of [-8, 8]) p.push([box(1.1, 1.3, 14, x, 12, -2), color], [box(1.1, 1.3, 14, x, 33, -2), color], [box(0.8, 17, 0.8, x, 0, 0).rotateX(0.69).translate(0, 22.5, -2), color]);
  for (const z of [-9, 5]) p.push([box(16, 1.3, 1.1, 0, 12, z), color], [box(17, 1.5, 1.3, 0, 34, z), color]);
  for (const x of [-2.4, 2.4]) p.push([box(1, 1.7, 66, x, 35.5, 12), color]);
  for (let i = 0; i < 12; i++) p.push([box(5, 0.5, 0.5, 0, 35.5, -19 + i * 5.7), color]);
  p.push([box(1.2, 16, 1.2, -2.4, 43, 2), color], [box(1.2, 16, 1.2, 2.4, 43, 2), color], [box(6, 1.2, 1.2, 0, 51, 2), color]);
  for (const x of [-2.4, 2.4]) p.push([cyl(0.16, 0.16, 43, 5).rotateX(1.2).translate(x, 43.4, 22), W], [cyl(0.16, 0.16, 25, 5).rotateX(-0.95).translate(x, 43.4, -8), W]);
  p.push([box(7, 5, 9, 0, 39, -12), W], [box(3.2, 3, 3.4, 0, 32.6, 14), W], [box(3.3, 1.3, 0.2, 0, 32.8, 15.7), 0x16324f], [box(5, 1, 3, 0, 34.2, 24), 0x2a3038]);
  for (const x of [-1.8, 1.8]) p.push([cyl(0.08, 0.08, 16, 4, x, 26, 24), 0x2a3038]);
  p.push([box(6.4, 0.6, 2.4, 0, 18, 24), 0xffc61a], [box(6, 2.6, 2.4, 0, 16.4, 24), 0x1f6fc4]);
  return join(p);
}
function cargo(): G {
  const s = new THREE.Shape([[-46, -8], [30, -8], [44, -3], [50, 0], [44, 3], [30, 8], [-46, 8]].map(([x, y]) => new THREE.Vector2(x, y)));
  const slab = (d: number, y: number) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0);
  const p: [G, number][] = [[slab(4.2, -4), 0xa3271f], [slab(7, 0.2), 0x14365c], [slab(0.5, 7.2), 0xe9eef2]];
  const C = [0xd8342b, 0x1f6fc4, 0xf08a1c, 0x2f9e62, 0xe9eef2, 0x6d4bb0];
  for (let i = 0; i < 9; i++) for (let k = -2; k <= 2; k++) for (let h = 0; h < 2 + Math.floor(rnd() * 3); h++) p.push([box(6.6, 2.5, 2.6, -22 + i * 6.9, 9 + h * 2.55, k * 2.75), pick(C)]);
  p.push([box(9, 18, 15, -37, 16, 0), 0xf4f6f8], [box(9.3, 1.6, 15.3, -37, 22, 0), 0x16324f], [box(5, 1, 21, -36, 25.4, 0), 0xf4f6f8], [cyl(1.6, 1.9, 7, 12, -40, 28, 0), 0xf08a1c], [cyl(0.2, 0.2, 9, 6, -34, 29, 0), 0xe9eef2]);
  return join(p);
}
function createPort(map: MapDef, g: THREE.Group, deep: boolean) {
  const hull = many(cargo(), solid(), (map.ships ?? []).map((s) => ({ x: s.x, y: 0, z: s.z, a: s.angle })));
  g.add(hull);
  const quays = map.quays ?? [], slabs: [G, number][] = [], posts: Spot[] = [];
  for (const q of quays) {
    slabs.push([box(q.w + 1.4, 40, q.d + 1.4, q.x, -16.6, q.z), 0xaab2b8], [box(q.w + 2, 0.7, q.d + 2, q.x, 3.2, q.z), 0xd8dde0], [box(q.w - 1.5, 0.75, q.d - 1.5, q.x, 3.25, q.z), 0x8c959c]);
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const L = ax ? q.d : q.w;
      slabs.push([ax ? box(0.8, 0.1, q.d - 4, q.x + ax * (q.w / 2 - 1.6), 3.68, q.z) : box(q.w - 4, 0.1, 0.8, q.x, 3.68, q.z + az * (q.d / 2 - 1.6)), 0xffc61a]);
      for (let i = 6; i < L - 4; i += 11) posts.push({ x: q.x + (ax ? ax * (q.w / 2 + 1) : i - L / 2), y: 1, z: q.z + (az ? az * (q.d / 2 + 1) : i - L / 2) });
    }
  }
  g.add(new THREE.Mesh(join(slabs), solid()));
  if (deep) return;
  g.add(many(new THREE.TorusGeometry(1, 0.42, 7, 14).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1c2026 }), posts));
  // Grues tournées vers le bassin
  const [mid, north, south, east, west] = quays, sets: [number, Spot[]][] = [
    [0xe0402a, [{ x: north.x - 230, y: 3.5, z: 262, a: Math.PI }, { x: north.x - 110, y: 3.5, z: 262, a: Math.PI }, { x: south.x + 190, y: 3.5, z: -278 }]],
    [0xf08a1c, [{ x: 60, y: 3.5, z: 47 }, { x: -50, y: 3.5, z: -47, a: Math.PI }, { x: south.x - 20, y: 3.5, z: -278 }]],
    [0x1f6fc4, [{ x: east.x - 66, y: 3.5, z: 70, a: -Math.PI / 2 }, { x: west.x + 60, y: 3.5, z: -60, a: Math.PI / 2 }, { x: west.x + 60, y: 3.5, z: 70, a: Math.PI / 2 }]],
  ];
  for (const [c, spots] of sets) g.add(many(crane(c), solid(), spots));
  // Conteneurs empilés
  const ribs = drawn(64, 32, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 32); for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#e2e2e2' : '#bdbdbd'; c.fillRect(i * 4, 2, 2, 28); } });
  const spots: Spot[] = [], C = [0xd8342b, 0x1f6fc4, 0xf08a1c, 0x2f9e62, 0xe9eef2, 0x6d4bb0, 0xffc61a, 0x25a7b8];
  const stacks = (x0: number, z0: number, nx: number, nz: number) => { for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const n = Math.floor(rnd() * 5); for (let h = 0; h < n; h++) spots.push({ x: x0 + i * 13.4, y: 4.9 + h * 2.7, z: z0 + j * 3.1, c: pick(C) }); } };
  stacks(mid.x - 82, -22, 12, 14); stacks(south.x - 250, south.z + 6, 8, 12); stacks(south.x + 60, south.z + 10, 13, 9); stacks(west.x - 50, -110, 5, 24); stacks(east.x - 20, -140, 4, 30); stacks(north.x - 300, north.z - 45, 11, 5);
  g.add(many(new THREE.BoxGeometry(12.6, 2.6, 2.6), new THREE.MeshLambertMaterial({ map: ribs }), spots));
  // Hangars et cuves
  const tanks: [G, number][] = [];
  for (let i = 0; i < 5; i++) tanks.push([cyl(11, 11, 15, 24, south.x - 230 + i * 27, 11, south.z - 45), 0xf4f6f8], [cyl(11.2, 11.2, 1.4, 24, south.x - 230 + i * 27, 14, south.z - 45), 0xe0402a], [cyl(0.5, 11, 2.4, 24, south.x - 230 + i * 27, 19.6, south.z - 45), 0xdfe5e9]);
  for (let i = 0; i < 4; i++) { const x = north.x + 30 + i * 60; tanks.push([box(50, 13, 34, x, 10, north.z - 45), i % 2 ? 0x3f7fb5 : 0xcfd6db], [box(52, 2, 36, x, 17, north.z - 45), 0x6a747c], [box(12, 9, 0.6, x - 10, 8, north.z - 62.2), 0x2a3038], [box(12, 9, 0.6, x + 12, 8, north.z - 62.2), 0x2a3038]); }
  g.add(new THREE.Mesh(join(tanks), solid()));
  // Gratte-ciel du front de mer, puis la ville à l'horizon
  [[70, '#2d6f9f', 14, 15], [110, '#3b86b8', 12, 18], [165, '#1d5482', 8, 21]].forEach(([H, tint, n, w], k) => {
    const near: Spot[] = [], N = n as number, h = H as number;
    for (let i = 0; i < N; i++) near.push({ x: north.x - 300 + ((i + k * 0.33) / N) * 610, y: 3, z: north.z + 22 + ((i * 37 + k * 23) % 60), a: 0, s: [0.8 + rnd() * 0.5, 0.75 + rnd() * 0.45, 0.8 + rnd() * 0.5] });
    for (let i = 0; i < N * 2; i++) { const a = -1.15 + (i / (N * 2)) * 5.4 + k * 0.1, r = 720 + rnd() * 260; near.push({ x: Math.sin(a) * r, y: 0, z: Math.cos(a) * r, a: rnd() * 3, s: [1.5 + rnd(), 0.8 + rnd() * 0.8, 1.5 + rnd()] }); }
    const W = w as number;
    g.add(many(new THREE.BoxGeometry(W, h, W).translate(0, h / 2, 0), glass(h, tint as string, '#ffe9b0'), near));
    if (k > 0) g.add(many(cyl(0.25, 0.7, 26, 6, 0, h + 12, 0), new THREE.MeshLambertMaterial({ color: 0xdfe5e9 }), near.slice(0, N)));
  });
  g.add(new THREE.Mesh(new THREE.RingGeometry(660, 1100, 48, 1, 0, 5.4).rotateX(-Math.PI / 2).rotateY(0.6).translate(0, 1.5, 0), new THREE.MeshLambertMaterial({ color: 0x7d8f86 })));
}

// ------------------------------------------------------------------ Monde futuriste
export const RING_SPOTS = [0.17, 0.5, 0.82];
export const SKYWAY = (map: MapDef) => new THREE.CatmullRomCurve3([[1, 40], [2, 58], [0, 46], [3, 60], [4, 44]].map(([i, y]) => new THREE.Vector3(map.islands[i].x, y, map.islands[i].z)), true);
function createFuture(map: MapDef, g: THREE.Group) {
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f6fb, roughness: 0.22, metalness: 0.25 }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 1.35, 2.1) });
  const pane = glass(60, '#2f8fd0', '#c8f6ff'); pane.map!.repeat.set(3, 3);
  const lathe = (p: number[][], n = 20) => new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), n);
  // Chaque tour : corps blanc, vitrages, anneaux lumineux
  const kinds: { body: G; glass: G; light: G; n: number }[] = [
    { n: 9, body: mergeGeometries([lathe([[9, 0], [5.5, 10], [4.2, 40], [3.4, 78], [2.2, 100], [0.7, 118], [0.05, 140]]), lathe([[4, 62], [15, 66], [19, 69], [15, 72], [3.6, 76]], 32)].map(bare))!, glass: lathe([[15.4, 66.6], [18, 68.4]], 32), light: mergeGeometries([new THREE.TorusGeometry(19, 0.5, 6, 40).rotateX(Math.PI / 2).translate(0, 69, 0), new THREE.TorusGeometry(5, 0.35, 6, 24).rotateX(Math.PI / 2).translate(0, 30, 0), new THREE.TorusGeometry(3, 0.35, 6, 24).rotateX(Math.PI / 2).translate(0, 92, 0)])! },
    { n: 12, body: mergeGeometries([lathe([[13, 0], [11, 3], [10, 50], [7, 72], [3, 84], [0.05, 87]]), lathe([[11, 24], [14, 26], [14, 28], [11, 30]], 28)].map(bare))!, glass: lathe([[10.95, 5], [10.4, 23], [10.3, 32], [10.1, 49], [7.3, 70]]), light: mergeGeometries([new THREE.TorusGeometry(14, 0.4, 6, 32).rotateX(Math.PI / 2).translate(0, 27, 0), new THREE.TorusGeometry(10.3, 0.4, 6, 32).rotateX(Math.PI / 2).translate(0, 51, 0)])! },
    { n: 10, body: mergeGeometries([lathe([[3.4, 0], [2.2, 8], [1.8, 30]]), lathe([[1.8, 28], [12, 32], [22, 36], [24, 37.5], [20, 40], [9, 43], [0.05, 44]], 36)].map(bare))!, glass: lathe([[8.8, 43.1], [8, 46.5], [4.5, 49.4], [0.05, 50.5]], 28), light: mergeGeometries([new THREE.TorusGeometry(24, 0.45, 6, 44).rotateX(Math.PI / 2).translate(0, 37.5, 0), new THREE.TorusGeometry(13, 0.3, 6, 32).rotateX(Math.PI / 2).translate(0, 32.6, 0)])! },
    { n: 9, body: mergeGeometries([[-1, 0], [1, 0.12]].map(([s, z]) => new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [9, 0], [5.4, 50], [1.4, 96 - s * 10], [0, 60]].map(([x, y]) => new THREE.Vector2(s * (x + 1.4), y))), { depth: 9, bevelEnabled: false }).translate(0, 0, -4.5 + z)).map(bare))!, glass: box(3.2, 62, 6, 0, 31, 0), light: mergeGeometries([20, 40, 60].map((y) => box(9, 0.6, 9.6, 0, y, 0)))! },
  ];
  const used: [number, number][] = [];
  for (const k of kinds) {
    const spots: Spot[] = [];
    for (let t = 0; t < 900 && spots.length < k.n; t++) {
      const i = pick(map.islands), a = rnd() * 6.28, r = Math.sqrt(rnd()) * i.r * 0.52, x = i.x + Math.sin(a) * r, z = i.z + Math.cos(a) * r;
      if (groundHeight(x, z) < 2.6 || !clearOf(x, z, 46) || used.some(([u, v]) => Math.hypot(u - x, v - z) < 27)) continue;
      used.push([x, z]); const s = 0.75 + rnd() * 0.5; spots.push({ x, y: 3.4, z, a: rnd() * 6, s: [s, s * (0.9 + rnd() * 0.4), s] });
    }
    for (let i = 0; i < 5; i++) { const a = rnd() * 6.28, r = 720 + rnd() * 350, s = 1.5 + rnd(); spots.push({ x: Math.sin(a) * r, y: -2, z: Math.cos(a) * r, a: 0, s: [s, s, s] }); }
    g.add(many(k.body, white, spots), many(k.glass, pane, spots), many(k.light, glow, spots));
  }
  // Îles en terrasses blanches bordées de lumière
  g.add(many(join([[cyl(66, 70, 2.4, 48, 0, 3, 0), 0xf4f8fc], [cyl(48, 48, 0.4, 48, 0, 4.4, 0), 0xcfe0ea], [cyl(30, 30, 0.5, 40, 0, 4.5, 0), 0x7fcf9c]]), solid(), map.islands.map((i) => ({ x: i.x, y: 0, z: i.z }))));
  g.add(many(new THREE.TorusGeometry(67.5, 0.5, 6, 64).rotateX(Math.PI / 2).translate(0, 4, 0), glow, map.islands.map((i) => ({ x: i.x, y: 0, z: i.z }))));
  // Voie aérienne de verre
  const way = SKYWAY(map);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(way, 160, 2.6, 10, true), new THREE.MeshStandardMaterial({ color: 0x9fe2ff, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.4, depthWrite: false })));
  const hoops: Spot[] = []; for (let i = 0; i < 60; i++) { const p = way.getPointAt(i / 60), t = way.getTangentAt(i / 60); hoops.push({ x: p.x, y: p.y, z: p.z, a: Math.atan2(t.x, t.z) }); }
  g.add(many(new THREE.TorusGeometry(2.8, 0.3, 6, 20), white, hoops));
}
/** Grands anneaux d'énergie que la course traverse. */
function createPortals(g: THREE.Group, mode: Mode) {
  const film = new THREE.MeshBasicMaterial({ color: 0x2fc8ff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const spots = RING_SPOTS.map((f) => { const p = at(f * TRACK_LENGTH); return { x: p.x, y: mode === 'sea' ? 9 : p.y, z: p.z, a: headingOf(p) }; });
  g.add(many(join([[new THREE.TorusGeometry(25, 2.2, 10, 56), 0xf1f6fb], ...[0, 1, 2, 3, 4, 5].map((i): [G, number] => [box(6, 7, 6.4, 0, 25, 0).rotateZ((i / 6) * Math.PI * 2), 0x3a4a63])]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.3 }), spots));
  g.add(many(new THREE.TorusGeometry(22.4, 0.7, 8, 56), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.6, 2.5) }), spots));
  const f = many(new THREE.CircleGeometry(22, 48), film, spots); f.renderOrder = 3; g.add(f);
}

// ------------------------------------------------------------------ Îles tropicales
function createTropic(g: THREE.Group) {
  const hut = join([[box(7, 0.4, 7, 0, 2.6, 0), 0x9a6a3c], ...[-3, 3].flatMap((x) => [-3, 3].map((z): [G, number] => [cyl(0.2, 0.2, 7, 6, x, 0.6, z), 0x6e4a2a])), [box(5.4, 3, 5.4, 0, 4.3, 0), 0xe6c48a], [box(1.6, 2.2, 0.2, 0, 3.9, 2.75), 0x4a2f1a], [new THREE.ConeGeometry(6, 3.6, 4).rotateY(Math.PI / 4).translate(0, 7.5, 0), 0xc79a4b], [new THREE.ConeGeometry(3.6, 1.8, 4).rotateY(Math.PI / 4).translate(0, 9.4, 0), 0xb0823a]]);
  const shade = join([[cyl(0.09, 0.09, 3.4, 6, 0, 1.7, 0), 0xf4f6f8], ...Array.from({ length: 8 }, (_, i): [G, number] => [new THREE.ConeGeometry(2.1, 0.9, 1, 1, true, (i / 8) * 6.2832, 0.7854).translate(0, 3.3, 0), i % 2 ? 0xffffff : 0xffffff])]);
  const seat = join([[box(0.9, 0.25, 2.4, 1.6, 0.5, 0), 0xffffff], [box(0.9, 0.2, 1, 0, 0, 0).rotateX(0.7).translate(1.6, 0.85, -1.4), 0x35c9ff]]);
  const huts: Spot[] = [], beach: Spot[] = [];
  for (let t = 0; t < 1500 && (huts.length < 16 || beach.length < 46); t++) {
    const p = at(rnd() * TRACK_LENGTH, (rnd() < 0.5 ? 1 : -1) * (28 + rnd() * 70)), h = groundHeight(p.x, p.z);
    if (!clearOf(p.x, p.z, 27)) continue;
    if (h > -2 && h < 0.4 && huts.length < 16 && huts.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 15)) huts.push({ x: p.x, y: 0, z: p.z, a: rnd() * 6 });
    else if (h > 0.9 && h < 2.4 && beach.length < 46) beach.push({ x: p.x, y: h, z: p.z, a: rnd() * 6, c: pick([0xff4f5e, 0xffc61a, 0x35c9ff, 0xff8a1e]) });
  }
  const m = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  g.add(many(hut, m(), huts), many(shade, m(), beach), many(seat, m(), beach.map(({ c: _c, ...p }) => p)));
}

// ------------------------------------------------------------------ Océan sauvage
function createWild(g: THREE.Group, map: MapDef) {
  // Aiguilles rocheuses hors du chenal, et un cargo échoué
  const spire = new THREE.ConeGeometry(1, 3, 7, 5), p = spire.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.round(p.getX(i) * 50), b = Math.round(p.getZ(i) * 50), y = Math.round(p.getY(i) * 50), k = 1 + 0.45 * Math.sin(a * 1.7 + b * 2.3 + y * 0.9); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); }
  spire.translate(0, 0.9, 0); const rock = spire.toNonIndexed(); rock.computeVertexNormals();
  const spots: Spot[] = [];
  for (let t = 0; t < 900 && spots.length < 46; t++) {
    const q = at(rnd() * TRACK_LENGTH, (rnd() < 0.5 ? 1 : -1) * (33 + rnd() * 60)), h = groundHeight(q.x, q.z);
    if (h > 1.5 || h < -11 || !clearOf(q.x, q.z, 32)) continue;
    const s = 3 + rnd() * 6; spots.push({ x: q.x, y: Math.min(h, -1), z: q.z, a: rnd() * 6, s: [s, s * (1 + rnd() * 1.4), s], c: pick([0x4b5057, 0x3c4147, 0x5b5f63]) });
  }
  g.add(many(rock, new THREE.MeshLambertMaterial({ flatShading: true }), spots));
  const i = map.islands[1], wreck = new THREE.Mesh(cargo(), new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x9a8a80 }));
  wreck.position.set(i.x - 20, 1, i.z - i.r * 0.72); wreck.rotation.set(0.32, 0.5, 0.12); if (clearOf(wreck.position.x, wreck.position.z, 60)) g.add(wreck);
}

// ------------------------------------------------------------------ Départ et arrivée
/** Arche gonflable à damier « FINISH », tribunes et public. */
export function createFinish(mode: Mode, clock: { value: number }): THREE.Group {
  const g = new THREE.Group(), out = [[-27, -3], [-21.5, 11], [-17, 15.5], [17, 15.5], [21.5, 11], [27, -3], [20, -3], [16.6, 8.5], [14.5, 10.4], [-14.5, 10.4], [-16.6, 8.5], [-20, -3]];
  const shape = new THREE.Shape(out.map(([x, y]) => new THREE.Vector2(x, y)));
  const art = drawn(1024, 384, (c) => {
    const X = (x: number) => ((x + 27) / 54) * 1024, Y = (y: number) => ((16 - y) / 19) * 384;
    c.fillStyle = '#0b1c38'; c.fillRect(0, 0, 1024, 384);
    for (let i = 0; i < 40; i++) for (let j = 0; j < 15; j++) { const x = i * 25.6, w = Math.abs(x + 13 - 512); if (w > 300) { c.fillStyle = (i + j) % 2 ? '#f4f7fa' : '#0b1c38'; c.fillRect(x, j * 25.6, 25.7, 25.7); } }
    c.fillStyle = '#1677ff'; c.fillRect(X(-16), Y(15.5), X(16) - X(-16), Y(10.2) - Y(15.5));
    c.fillStyle = '#ff8a1e'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(X(s * 16), Y(15.6)); c.lineTo(X(s * 13.4), Y(15.6)); c.lineTo(X(s * 14.4), Y(10.2)); c.lineTo(X(s * 17), Y(10.2)); c.fill(); }
    c.fillStyle = '#fff'; c.font = 'italic 900 96px "Arial Black", Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('FINISH', 512, Y(12.75));
    for (const s of [-1, 1]) { c.fillStyle = '#35c9ff'; c.save(); c.translate(X(s * 21.6), Y(4.4)); c.rotate(s * -0.35); c.fillRect(-34, -34, 68, 68); c.fillStyle = '#071a33'; c.fillRect(-26, -26, 52, 52); c.fillStyle = '#ffd23c'; c.beginPath(); c.moveTo(8, -22); c.lineTo(-14, 4); c.lineTo(-2, 4); c.lineTo(-8, 22); c.lineTo(14, -5); c.lineTo(2, -5); c.fill(); c.restore(); }
  });
  const face = new THREE.ShapeGeometry(shape), q = face.attributes.position, uv = face.attributes.uv;
  for (let i = 0; i < q.count; i++) uv.setXY(i, (q.getX(i) + 27) / 54, (q.getY(i) + 3) / 19);
  const m = new THREE.MeshLambertMaterial({ map: art, emissive: 0xffffff, emissiveMap: art, emissiveIntensity: 0.25 });
  const back = new THREE.Mesh(face, m); back.position.z = 1.55; const front = new THREE.Mesh(face, m); front.rotation.y = Math.PI; front.position.z = -1.55;
  g.add(back, front, new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false }).translate(0, 0, -1.5), new THREE.MeshLambertMaterial({ color: 0x1b3f78 })));
  if (mode === 'deep') return g;
  // Tribunes flottantes : gradins, toit, spectateurs qui sautent
  const stand: [G, number][] = [[box(30, 1.6, 13, 0, 0, 0), 0x24466f], [box(31, 0.5, 14, 0, 9.6, 1), 0xf4f7fa], [box(31, 1.1, 0.4, 0, 9.4, -5.9), 0xff8a1e], [box(31, 9, 0.5, 0, 5, 6.6), 0x2f5c92]];
  for (let r = 0; r < 5; r++) stand.push([box(29, 1.05 * (r + 1), 2.1, 0, 0.8 + 0.52 * (r + 1), -4.5 + r * 2.1), r % 2 ? 0x3d74b3 : 0x2f62a0]);
  for (const x of [-15, 15]) for (const z of [-5, 6]) stand.push([box(0.5, 9, 0.5, x, 5, z), 0xdfe5e9]);
  const places: Spot[] = [], crowd: Spot[] = [];
  for (const side of [-1, 1]) for (const along of [-48, -14, 26]) {
    const a = at(along, side * 38), h = groundHeight(a.x, a.z);
    if (h > 6) continue;
    // Repère local : l'axe z du portique suit la course
    const lx = -side * 38, base = Math.max(h, 0), z = along, turn = -side * (Math.PI / 2);
    places.push({ x: lx, y: base, z, a: turn });
    for (let r = 0; r < 5; r++) for (let i = 0; i < 20; i++) {
      if (rnd() < 0.18) continue;
      const px = -13.6 + i * 1.43, pz = -4.5 + r * 2.1, c = Math.cos(turn), s = Math.sin(turn);
      crowd.push({ x: lx + px * c + pz * s, y: base + 1.35 + 1.04 * (r + 1), z: z - px * s + pz * c, a: turn, c: pick([0xff4f5e, 0xffc61a, 0x35c9ff, 0xff8a1e, 0xf4f7fa, 0x7dd36a, 0xb06bff]) });
    }
  }
  g.add(many(join(stand), solid(), places));
  const fan = new THREE.MeshLambertMaterial({ vertexColors: true });
  fan.onBeforeCompile = (s) => { s.uniforms.uT = clock; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat k = float(gl_InstanceID); transformed.y += abs(sin(uT*(5.+mod(k,3.))+k*1.7))*.38;'); };
  g.add(many(join([[box(0.62, 0.95, 0.42, 0, 0.5, 0), 0xffffff], [new THREE.SphereGeometry(0.27, 7, 5).translate(0, 1.25, 0), 0xc98f68], [box(0.16, 0.75, 0.16, -0.4, 1.25, 0), 0xc98f68], [box(0.16, 0.75, 0.16, 0.4, 1.25, 0), 0xc98f68]]), fan, crowd));
  return g;
}

export function createPlace(map: MapDef, mode: Mode): THREE.Group {
  const g = new THREE.Group(), deep = mode === 'deep';
  seed = 7;
  if (map.kind === 'port') createPort(map, g, deep);
  if (map.kind === 'future') { if (!deep) createFuture(map, g); createPortals(g, mode); }
  if (map.kind === 'tropic' && !deep) createTropic(g);
  if (map.kind === 'storm' && !deep) createWild(g, map);
  return g;
}
