// Circuit chargé : tracé, checkpoints, tremplins et objets. Les tableaux sont remplis sur place par loadTrack.
import { MAPS, type MapDef, type Mode } from './maps.ts';

export const GATE_HALF = 24;
export interface Sample { x: number; y: number; z: number; tx: number; tz: number; s: number; bend: number }
export interface Ramp { x: number; z: number; tx: number; tz: number; len: number; half: number; height: number }
export type Item = 'speed' | 'rocket' | 'jetpack' | 'shield';
export type PickupType = 'coin' | 'mine' | 'pad' | Item;
export interface Pickup { type: PickupType; x: number; y: number; z: number; tx: number; tz: number; off: number }

export const TRACK: Sample[] = [], GATES: Sample[] = [], RAMPS: Ramp[] = [];
export let TRACK_LENGTH = 0, LAPS = 3, MODE: Mode = 'sea';

/** Point du circuit à l'abscisse s (mètres), décalé de `lat` mètres vers la droite. */
export function at(s: number, lat = 0): Sample {
  const n = TRACK.length, p = TRACK[((Math.round((s / TRACK_LENGTH) * n) % n) + n) % n];
  return { ...p, x: p.x - p.tz * lat, z: p.z + p.tx * lat };
}
/** Les quatre zones du monde sous-marin, dans l'ordre du circuit. */
export const ZONES = ['Jardin de corail', 'Forêt de kelp', 'Cité engloutie', 'Les abysses'];
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Part de chaque zone à la fraction f du tour (la somme vaut 1). */
export function zoneWeights(f: number): number[] {
  const e = (a: number) => smooth(a - 0.03, a + 0.03, f), k = e(0.24), r = e(0.48), a = e(0.71), c = e(0.93);
  return [1 - k + c, k - r, r - a, a - c];
}
/** Profondeur du parcours : lagon clair, puis forêt, ruines et canyon abyssal. */
const DEPTH = [[0, -12], [0.2, -13], [0.3, -19], [0.45, -20], [0.54, -27], [0.67, -28], [0.77, -42], [0.86, -42], [1, -12]];
function depthOf(f: number) {
  const i = DEPTH.findIndex((d, n) => n > 0 && f <= d[0]), a = DEPTH[Math.max(i, 1) - 1], b = DEPTH[Math.max(i, 1)];
  return a[1] + (b[1] - a[1]) * smooth(a[0], b[0], f);
}
export const headingOf = (p: { tx: number; tz: number }) => Math.atan2(p.tx, p.tz);
const nearest = (x: number, z: number) => TRACK.reduce((b, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(b.x - x, b.z - z) ? p : b));

export function loadTrack(map: MapDef, mode: Mode) {
  MODE = mode; LAPS = map.laps;
  const P = map.track, raw: [number, number][] = [], n = P.length;
  for (let i = 0; i < n; i++) for (let k = 0; k < 40; k++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => P[(i + o + n) % n]), t = k / 40;
    const f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
    raw.push([f(0), f(1)]);
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) { const p = raw[i - 1], q = raw[i % raw.length]; cum.push(cum[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
  TRACK_LENGTH = cum[raw.length];
  const count = Math.round(TRACK_LENGTH / 3);
  TRACK.length = GATES.length = RAMPS.length = 0;
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i / count) * TRACK_LENGTH, u = (i / count) * Math.PI * 2;
    while (cum[j + 1] < s) j++;
    const p = raw[j], q = raw[(j + 1) % raw.length], t = (s - cum[j]) / (cum[j + 1] - cum[j]);
    // Altitude du parcours : la course ondule sous l'eau et dans le ciel
    const y = mode === 'sea' ? 0 : mode === 'deep' ? depthOf(i / count) + 1.4 * Math.sin(u * 7) : 25 + 11 * Math.sin(u * 3 + 1) + 4 * Math.sin(u * 5);
    TRACK.push({ x: p[0] + (q[0] - p[0]) * t, y, z: p[1] + (q[1] - p[1]) * t, tx: 0, tz: 1, s, bend: 0 });
  }
  const A = map.arch;
  if (A && mode !== 'sea') for (const p of TRACK) { // on passe sous l'arche
    const k = Math.exp(-(((p.x - A.x) ** 2 + (p.z - A.z) ** 2) / 45 ** 2));
    p.y += ((mode === 'air' ? 8 : -11) - p.y) * k;
  }
  TRACK.forEach((p, i) => { const a = TRACK[(i - 1 + count) % count], b = TRACK[(i + 1) % count], l = Math.hypot(b.x - a.x, b.z - a.z); p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l; });
  TRACK.forEach((p, i) => { const a = TRACK[(i - 4 + count) % count], b = TRACK[(i + 4) % count]; p.bend = a.tx * b.tz - a.tz * b.tx; }); // > 0 : virage à droite
  GATES.push(at(0), ...(map.gates ? map.gates.map(([x, z]) => at(nearest(x, z).s)) : [1, 2, 3, 4, 5, 6].map((i) => at((TRACK_LENGTH * i) / 7))));
  if (mode === 'sea') for (const [f, lat] of map.ramps) { const p = at(f * TRACK_LENGTH, lat); RAMPS.push({ x: p.x, z: p.z, tx: p.tx, tz: p.tz, len: 9, half: 3.6, height: 2.5 }); }
}

/** Banc de poissons dorés à croquer (mode sous-marin) ; h* : place d'origine, le poisson s'écarte quand on approche. */
export interface Prey { x: number; y: number; z: number; hx: number; hy: number; hz: number; off: number; school: number }
export const SCHOOL = 5;
export function makePrey(): Prey[] {
  const out: Prey[] = [];
  if (MODE !== 'deep') return out;
  for (let n = 0; (n + 1) * 32 < TRACK_LENGTH; n++) for (let i = 0; i < SCHOOL; i++) {
    const p = at(18 + n * 32 + i * 3.2, Math.sin(n * 2.4) * 8.5 + Math.sin(i * 1.3 + n) * 1.2), y = p.y + Math.sin(n * 1.7) * 2.6 + Math.sin(i * 0.9) * 0.5;
    out.push({ x: p.x, y, z: p.z, hx: p.x, hy: y, hz: p.z, off: 0, school: n });
  }
  return out;
}

export function makePickups(): Pickup[] {
  const out: Pickup[] = [], L = TRACK_LENGTH, dry = MODE === 'sea';
  const add = (type: PickupType, s: number, lat: number, up = 0) => {
    const p = at(s, lat);
    if (RAMPS.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < 7)) return;
    out.push({ type, x: p.x, y: p.y + up, z: p.z, tx: p.tx, tz: p.tz, off: 0 });
  };
  for (const [f, lat, curve] of [[0.045, -6, 0], [0.14, -5, 0], [0.27, 3, 6], [0.4, -4, 0], [0.5, 0, 0], [0.62, 6, -5], [0.72, -5, 0], [0.9, 5, 0]])
    for (let i = 0; i < 6; i++) add('coin', L * f + i * 7, lat + curve * Math.sin((i / 5) * Math.PI));
  // Rangées de bonus : on voit ce que l'on prend
  const kinds: Item[] = dry ? ['rocket', 'speed', 'jetpack', 'shield'] : ['rocket', 'speed', 'rocket', 'shield'];
  [0.075, 0.22, 0.345, 0.47, 0.6, 0.7, 0.83, 0.95].forEach((f, r) => [-9, -3, 3, 9].forEach((lat, i) => add(kinds[(i + r) % 4], L * f, lat)));
  for (const [f, lat] of [[0.2, -9], [0.32, 9], [0.56, -8], [0.66, 8], [0.8, 1], [0.87, -10]]) add('mine', L * f, lat);
  for (const [f, lat] of [[0.02, 5], [0.115, 4], [0.245, -5], [0.38, 5], [0.53, 4], [0.645, -5], [0.78, 7], [0.975, -4]]) add('pad', L * f, lat);
  return out;
}
loadTrack(MAPS[0], 'sea');
