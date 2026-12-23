// Fonds marins : jardin de corail, forêt de kelp, cité engloutie (ou épaves, dômes selon le lieu) et abysses.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapDef } from './maps.ts';
import { join, many } from './places.ts';
import { groundHeight } from './terrain.ts';
import { TRACK_LENGTH, at, headingOf, zoneWeights } from './track.ts';
import { CLOCK, caustics, paint, rockGeometry, scatter } from './world.ts';

type G = THREE.BufferGeometry;
const R = Math.random;
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): G => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (a: number, b: number, h: number, n: number, x = 0, y = 0, z = 0): G => new THREE.CylinderGeometry(a, b, h, n).translate(x, y, z);
const mat = () => caustics(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));

/** Balancement par le courant, plus fort vers le sommet. */
export function sway<T extends THREE.Material>(m: T, height: number, force: number): T {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uSway = CLOCK;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSway;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { float h = clamp(position.y/${height.toFixed(1)},0.,1.), q = float(gl_InstanceID)*1.7; float b = h*h*${force.toFixed(2)};
        transformed.x += b*(sin(uSway*.9+q+h*3.)+.5*sin(uSway*1.7+q*2.+h*5.)); transformed.z += b*.8*cos(uSway*.75+q*1.3+h*2.5); }`);
  };
  m.customProgramCacheKey = () => `sway${height}_${force}`;
  return m;
}

function branch(color: number, up: number, spread: number): G {
  const parts: G[] = [], Y = new THREE.Vector3(0, 1, 0);
  const grow = (p: THREE.Vector3, d: THREE.Vector3, l: number, r: number, n: number) => {
    const e = p.clone().addScaledVector(d, l);
    parts.push(new THREE.CylinderGeometry(r * 0.72, r, l, 4, 1, n > 0).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d)).translate(p.x, p.y, p.z));
    if (n) for (let i = 0; i < 3; i++) grow(e, d.clone().add(new THREE.Vector3((R() - 0.5) * spread, up, (R() - 0.5) * spread)).normalize(), l * 0.74, r * 0.72, n - 1);
  };
  grow(new THREE.Vector3(0, -0.2, 0), Y.clone(), 0.9, 0.2, 3);
  return paint(mergeGeometries(parts)!, color, 0.3);
}
const tubes = (color: number) => paint(mergeGeometries([[0, 0, 1.9], [0.6, 0.3, 1.3], [-0.5, 0.45, 1.5], [0.1, -0.6, 1.1], [-0.5, -0.4, 0.8]].map(([x, z, h]) => new THREE.CylinderGeometry(0.36, 0.22, h, 8, 1, true).translate(x, h / 2 - 0.1, z)))!, color, 0.2);
const table = (color: number) => paint(mergeGeometries([[0, 1.1, 1.7], [0.5, 1.6, 1.2], [-0.4, 2, 0.9]].map(([x, y, r]) => new THREE.CylinderGeometry(r, r * 0.8, 0.16, 11).translate(x, y, x * 0.6)).concat(new THREE.CylinderGeometry(0.2, 0.35, 2.1, 6).translate(0, 1, 0)))!, color, 0.25);
function brain(color: number): G { const g = new THREE.SphereGeometry(1, 16, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.07 * Math.sin(p.getX(i) * 14 + Math.sin(p.getZ(i) * 9) * 2) ; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k); } g.computeVertexNormals(); return paint(g, color, 0.2); }
const anemone = (color: number) => mergeGeometries([paint(new THREE.CylinderGeometry(0.5, 0.4, 0.5, 10).translate(0, 0.2, 0), 0x8a4f7a), ...Array.from({ length: 22 }, (_, i) => { const a = i * 2.4, r = 0.12 + (i / 22) * 0.4; return paint(new THREE.ConeGeometry(0.07, 1.1, 4).translate(0, 0.55, 0).rotateX(r * 1.3).rotateY(a).translate(Math.sin(a) * r, 0.4, Math.cos(a) * r), color, 0.3); })])!;
function kelp(H: number): G {
  const parts: G[] = [new THREE.CylinderGeometry(0.05, 0.09, H, 4, 10, true).translate(0, H / 2, 0)];
  for (let y = 1; y < H; y += 0.85) { const a = y * 2.3, l = new THREE.PlaneGeometry(0.42, 1.9, 1, 2).translate(0, 0.95, 0), p = l.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 1.9; p.setXYZ(i, p.getX(i) * Math.sin(Math.min(1, t + 0.25) * 2.6), p.getY(i), t * t * 0.5); } parts.push(l.rotateX(0.85).rotateY(a).translate(0, y, 0)); }
  const g = mergeGeometries(parts)!; g.computeVertexNormals();
  return g;
}

/** Colonnes de part et d'autre du parcours, linteaux, temple et obélisques gravés. */
function ruins(g: THREE.Group) {
  const stone = 0xb9b7a0, moss = 0x6f8f70;
  const column = (h: number) => join([[box(3.4, 0.9, 3.4, 0, 0.4, 0), stone], [cyl(1.05, 1.25, h, 12, 0, h / 2 + 0.8, 0), stone], ...[0.25, 0.5, 0.75].map((k): [G, number] => [cyl(1.2, 1.2, 0.3, 12, 0, h * k + 0.8, 0), moss])]);
  const cap = join([[cyl(1.7, 1.1, 1, 12, 0, 0.5, 0), stone], [box(3.6, 0.8, 3.6, 0, 1.4, 0), stone]]);
  type S = { x: number; y: number; z: number; a: number; s?: [number, number, number] };
  const tall: S[] = [], broken: S[] = [], caps: S[] = [], beams: S[] = [], fallen: S[] = [], obelisk: S[] = [];
  let n = 0;
  for (let s = 0; s < TRACK_LENGTH; s += 15) {
    if (zoneWeights(s / TRACK_LENGTH)[2] < 0.75) continue;
    n++;
    const c = at(s), a = headingOf(c), lintel = n % 3 === 1;
    for (const side of [-1, 1]) {
      const p = at(s, side * 20), y = groundHeight(p.x, p.z) - 0.6, H = c.y + 11 - y;
      if (lintel || (n + (side > 0 ? 1 : 0)) % 4) { tall.push({ x: p.x, y, z: p.z, a, s: [1.15, H / 15, 1.15] }); caps.push({ x: p.x, y: y + H, z: p.z, a, s: [1.15, 1, 1.15] }); }
      else { broken.push({ x: p.x, y, z: p.z, a: a + 1 }); const f = at(s + 6, side * 25); fallen.push({ x: f.x, y: groundHeight(f.x, f.z) + 1, z: f.z, a: a + 0.7 * side }); }
      if (n % 4 === 2) { const o = at(s + 7, side * 31); obelisk.push({ x: o.x, y: groundHeight(o.x, o.z) - 1, z: o.z, a }); }
    }
    if (lintel) beams.push({ x: c.x, y: c.y + 13.6, z: c.z, a });
  }
  g.add(many(column(14.2), mat(), tall), many(column(5), mat(), broken), many(cap, mat(), caps), many(join([[box(47, 2.2, 3.6), stone], [box(48, 0.7, 4.3, 0, 1.4, 0), stone], ...Array.from({ length: 11 }, (_, i): [G, number] => [box(1.5, 1.5, 3.9, -20 + i * 4, 0, 0), 0x8f9a86])]), mat(), beams), many(cyl(1.1, 1.2, 12, 12).rotateZ(Math.PI / 2) && paint(cyl(1.1, 1.2, 12, 12).rotateZ(Math.PI / 2), stone, 0.15), mat(), fallen));
  const runes = mergeGeometries([3, 5, 7, 9, 11].flatMap((y) => [box(1.3, 0.22, 3.05 - y * 0.12, 0, y, 0), box(0.24, 1, 3.05 - y * 0.12, (y % 4) * 0.3 - 0.4, y + 0.6, 0)]))!;
  g.add(many(paint(new THREE.CylinderGeometry(0.9, 2.1, 15, 4).rotateY(Math.PI / 4).translate(0, 7.5, 0), 0x5e6f72, 0.15), mat(), obelisk), many(runes, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 1.3, 1.5) }), obelisk));
  // Temple à fronton
  const t: [G, number][] = [];
  for (let i = 0; i < 4; i++) t.push([box(34 - i * 2.6, 1.1, 24 - i * 2.6, 0, i * 1.1, 0), stone]);
  for (let i = 0; i < 6; i++) for (const z of [-7, 7]) t.push([cyl(0.95, 1.1, 11, 10, -11 + i * 4.4, 9.5, z), stone], [box(2.6, 0.7, 2.6, -11 + i * 4.4, 15.2, z), stone]);
  t.push([box(27, 1.8, 18, 0, 16.4, 0), stone], [new THREE.CylinderGeometry(10.5, 10.5, 25, 3).rotateX(Math.PI / 2).rotateZ(0).rotateY(Math.PI / 2).scale(1, 0.42, 1).translate(0, 19.4, 0), 0xa6a48e], [new THREE.SphereGeometry(2.6, 16, 12).translate(0, 7.5, 0), 0x7fd8e6]);
  for (const f of [0.56, 0.66]) { const p = at(f * TRACK_LENGTH, 54), m = new THREE.Mesh(join(t), mat()); m.position.set(p.x, groundHeight(p.x, p.z) - 1, p.z); m.rotation.set(0.05, headingOf(p) + Math.PI / 2, -0.06); g.add(m); }
}

/** Épave de galion ou de cargo, selon le lieu. */
function wrecks(g: THREE.Group, spots: [number, number, number][]) {
  const wood: [G, number][] = [];
  for (let i = -6; i <= 6; i++) { const w = 4.6 * Math.sqrt(1 - (i / 7) ** 2); wood.push([new THREE.TorusGeometry(w, 0.28, 5, 12, Math.PI).rotateZ(Math.PI).translate(0, 4.4, i * 2.4), 0x5d432c]); }
  for (let j = 0; j < 12; j++) { const a = Math.PI + (j / 11) * Math.PI; if (j !== 3 && j !== 7) wood.push([box(0.14, 1.05, 27 - Math.abs(j - 5.5) * 1.5).rotateZ(a).translate(Math.cos(a) * 4.3, 4.4 + Math.sin(a) * 4.3, 0), j % 2 ? 0x7a5a3c : 0x6a4d33]); }
  wood.push([box(7.4, 0.3, 11, 0, 4.6, 5), 0x7a5a3c], [box(7.8, 3.6, 6, 0, 6, -12), 0x6a4d33], [box(8.4, 0.5, 7, 0, 8, -12), 0x7a5a3c], [cyl(0.28, 0.42, 19, 8, 0, 11, 3), 0x5d432c], [cyl(0.26, 0.36, 13, 8, 0, 9, -6), 0x5d432c], [cyl(0.14, 0.14, 11, 6).rotateZ(Math.PI / 2).translate(0, 16, 3), 0x5d432c], [cyl(0.14, 0.14, 8, 6).rotateZ(Math.PI / 2 + 0.3).translate(0, 11, 3), 0x5d432c], [cyl(0.12, 0.26, 10, 6).rotateX(1.2).translate(0, 7.4, 18), 0x5d432c]);
  const m = mat(), geo = join(wood);
  for (const [f, lat, k] of spots) { const p = at(f * TRACK_LENGTH, lat), w = new THREE.Mesh(geo, m); w.position.set(p.x, groundHeight(p.x, p.z) - 0.5, p.z); w.rotation.set(0.08, headingOf(p) + 0.5, lat > 0 ? -0.35 : 0.35); w.scale.setScalar(k); g.add(w); }
}

/** Dômes habités du Monde Futuriste. */
function domes(g: THREE.Group) {
  const spots: { x: number; y: number; z: number; s: [number, number, number] }[] = [];
  for (let s = 0; s < TRACK_LENGTH; s += 34) for (const side of [-1, 1]) { if (zoneWeights(s / TRACK_LENGTH)[2] < 0.6) continue; const k = 0.7 + R() * 0.9, p = at(s + side * 9, side * (26 + k * 10)); spots.push({ x: p.x, y: groundHeight(p.x, p.z), z: p.z, s: [k, k, k] }); }
  const shell = new THREE.MeshStandardMaterial({ color: 0x8fe6ff, transparent: true, opacity: 0.24, roughness: 0.05, metalness: 0.5, depthWrite: false, side: THREE.DoubleSide });
  const inside: [G, number][] = []; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = Math.sqrt(i / 9) * 7, h = 9 - r * 0.8 + (i % 3); inside.push([cyl(0.9, 1.2, h, 10, Math.cos(a) * r, h / 2, Math.sin(a) * r), 0xeaf4fa]); }
  const lights = mergeGeometries([new THREE.TorusGeometry(10.6, 0.35, 6, 40).rotateX(Math.PI / 2).translate(0, 0.6, 0), ...Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, r = Math.sqrt(i / 9) * 7; return new THREE.TorusGeometry(1.25, 0.16, 5, 14).rotateX(Math.PI / 2).translate(Math.cos(a) * r, 3 + (i % 4), Math.sin(a) * r); })])!;
  const d = many(new THREE.SphereGeometry(10.5, 24, 12, 0, 6.2832, 0, Math.PI / 2), shell, spots); d.renderOrder = 2;
  g.add(d, many(join([[cyl(11.4, 12.5, 1.6, 32, 0, 0, 0), 0xdfe9f0], ...inside]), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x24506a }), spots), many(lights, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.5, 2.2) }), spots));
}

function abyss(g: THREE.Group) {
  // Plantes et cristaux qui produisent leur propre lumière
  const stalk = mergeGeometries([0, 1, 2, 3, 4].map((i) => { const h = 2 + (i % 3) * 1.1, a = i * 1.3; return mergeGeometries([new THREE.CylinderGeometry(0.05, 0.09, h, 4).translate(0, h / 2, 0), new THREE.SphereGeometry(0.34, 8, 6).translate(0, h, 0)])!.rotateX(0.2 + i * 0.04).rotateY(a); }))!;
  const crystal = mergeGeometries([[0, 0, 3.4], [0.5, 0.45, 2.2], [-0.55, 0.3, 1.9], [0.1, -0.6, 2.4]].map(([x, z, h]) => new THREE.CylinderGeometry(0.02, 0.42, h, 5).rotateX(z * 0.5).rotateZ(-x * 0.5).translate(x, h / 2 - 0.2, z)))!;
  const glow = (r: number, gg: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, gg, b) });
  const any = (h: number) => h < -9, size = (a: number, b: number) => (o: THREE.Object3D, _h: number, rnd: () => number) => o.scale.setScalar(a + rnd() * b);
  const near: [number, number] = [5, 46];
  g.add(
    scatter(stalk, sway(glow(0.1, 1.5, 1.35), 4, 0.5), 150, any, size(0.8, 1.6), 101, { near, zone: 3 }), scatter(stalk.clone(), sway(glow(1.5, 0.25, 1.4), 4, 0.5), 120, any, size(0.8, 1.6), 103, { near, zone: 3 }),
    scatter(crystal, glow(0.25, 0.55, 1.9), 90, any, size(0.8, 2.2), 107, { near: [15, 50], zone: 3 }), scatter(crystal.clone(), glow(1.4, 0.75, 0.15), 40, any, size(0.7, 1.4), 109, { near: [15, 50], zone: 3 }),
    scatter(paint(new THREE.CylinderGeometry(0.5, 1.5, 5, 8, 3).translate(0, 2, 0), 0x3b3235, 0.4), mat(), 40, any, size(0.7, 1.2), 113, { near: [8, 40], zone: 3 }),
  );
}

export function createSeabed(map: MapDef): THREE.Group {
  const g = new THREE.Group(), any = (h: number) => h < -4;
  const size = (a: number, b: number) => (o: THREE.Object3D, _h: number, rnd: () => number) => o.scale.setScalar(a + rnd() * b);
  const reef: { near: [number, number]; zone: number } = { near: [3, 58], zone: 0 }, edge: { near: [number, number]; zone: number } = { near: [12, 58], zone: 0 };
  const C = [0xff5f7a, 0xffa02e, 0xb06bff, 0xff7fd0];
  C.forEach((c, i) => g.add(scatter(branch(c, 0.25 + i * 0.12, 1.9 - i * 0.25), mat(), 105, any, size(1.4, 2.6), 61 + i * 2, edge)));
  g.add(
    scatter(tubes(0xffd23c), mat(), 110, any, size(1.2, 2), 73, reef), scatter(tubes(0x3fd0c0), mat(), 110, any, size(1.2, 2), 79, reef),
    scatter(table(0x4fb8e8), mat(), 80, any, size(1.4, 2.2), 81, edge), scatter(table(0xe86a4f), mat(), 80, any, size(1.4, 2.2), 87, edge),
    scatter(brain(0xd9c46a), mat(), 70, any, size(1, 2), 91, reef), scatter(brain(0x7fcf8a), mat(), 60, any, size(1, 2), 93, reef),
    scatter(anemone(0xff9fd8), sway(new THREE.MeshLambertMaterial({ vertexColors: true }), 1.6, 0.25), 90, any, size(1.1, 1.6), 95, reef), scatter(anemone(0x9affc8), sway(new THREE.MeshLambertMaterial({ vertexColors: true }), 1.6, 0.25), 80, any, size(1.1, 1.6), 97, reef),
    scatter(paint(kelp(17), 0x5f8f2c, 0.35), sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 17, 2.2), 330, any, size(0.75, 0.6), 83, { near: [17, 60], zone: 1 }),
    scatter(paint(kelp(6), 0x86a83a, 0.35), sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 6, 0.9), 200, any, size(0.6, 0.7), 85, { near: [2, 40], zone: 1 }),
    scatter(paint(rockGeometry(1), 0x6f7480, 0.2), mat(), 210, any, size(1.5, 4.5), 89, { near: [15, 76] }),
  );
  if (map.kind === 'future') domes(g); else if (map.kind === 'storm') wrecks(g, [[0.52, 30, 1.7], [0.565, -30, 1.4], [0.61, 32, 1.9], [0.66, -31, 1.6]]); else ruins(g);
  if (map.kind !== 'future') wrecks(g, [[0.225, 34, 1.5]]);
  abyss(g);
  return g;
}
