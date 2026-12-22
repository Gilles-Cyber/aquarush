// Circuit « Baie du Phare » : tracé, checkpoints, tremplins et objets. Données pures.
export const LAPS = 3;
export const GATE_HALF = 24;
const POINTS: [number, number][] = [
  [85, -165], [160, -125], [182, -50], [195, 35], [192, 118], [118, 163], [30, 188], [-52, 205],
  [-86, 150], [-108, 75], [-155, 0], [-222, -68], [-230, -155], [-160, -222], [-60, -205],
];
export interface Sample { x: number; z: number; tx: number; tz: number; s: number }

/** Échantillons réguliers (environ 3 m) le long d'une courbe fermée. */
export const TRACK: Sample[] = [];
export let TRACK_LENGTH = 0;
{
  const raw: [number, number][] = [], n = POINTS.length;
  for (let i = 0; i < n; i++) for (let k = 0; k < 40; k++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => POINTS[(i + o + n) % n]), t = k / 40;
    const f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
    raw.push([f(0), f(1)]);
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const p = raw[i - 1], q = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  TRACK_LENGTH = cum[raw.length];
  const count = Math.round(TRACK_LENGTH / 3);
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i / count) * TRACK_LENGTH;
    while (cum[j + 1] < s) j++;
    const p = raw[j], q = raw[(j + 1) % raw.length], t = (s - cum[j]) / (cum[j + 1] - cum[j]);
    TRACK.push({ x: p[0] + (q[0] - p[0]) * t, z: p[1] + (q[1] - p[1]) * t, tx: 0, tz: 1, s });
  }
  TRACK.forEach((p, i) => {
    const a = TRACK[(i - 1 + count) % count], b = TRACK[(i + 1) % count], l = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l;
  });
}

/** Point du circuit à l'abscisse s (mètres), décalé de `lat` mètres vers la droite. */
export function at(s: number, lat = 0): Sample {
  const n = TRACK.length, p = TRACK[((Math.round((s / TRACK_LENGTH) * n) % n) + n) % n];
  return { ...p, x: p.x - p.tz * lat, z: p.z + p.tx * lat };
}
export const headingOf = (p: Sample) => Math.atan2(p.tx, p.tz);

const near = (x: number, z: number) => TRACK.reduce((b, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(b.x - x, b.z - z) ? p : b)).s;
/** Le checkpoint 0 est la ligne de départ. Aucun entre l'entrée et la sortie du raccourci du récif. */
export const GATES: Sample[] = [0, near(188, -10), near(150, 145), near(-15, 200), near(-86, 150), near(-150, 5), near(-70, -207)].map((s) => at(s));

export interface Ramp { x: number; z: number; tx: number; tz: number; len: number; half: number; height: number }
const ramp = (s: number, lat: number): Ramp => { const p = at(s, lat); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz, len: 9, half: 3.6, height: 2.5 }; };
export const RAMPS = [ramp(near(190, 40), 5), ramp(near(70, 176), -5), ramp(near(-125, 45), 4), ramp(near(-227, -110), -5)];

export type PickupType = 'coin' | 'box' | 'mine' | 'ring';
export interface Pickup { type: PickupType; x: number; z: number; tx: number; tz: number; off: number }
export const makePickups = (): Pickup[] => {
  const out: Pickup[] = [];
  const add = (type: PickupType, s: number, lat: number) => { const p = at(s, lat); out.push({ type, x: p.x, z: p.z, tx: p.tx, tz: p.tz, off: 0 }); };
  const L = TRACK_LENGTH;
  for (const [f, lat, curve] of [[0.045, -6, 0], [0.14, 5, 0], [0.27, 3, 6], [0.37, -4, 0], [0.5, 0, 0], [0.62, 6, -5], [0.74, -5, 0], [0.9, 5, 0]])
    for (let i = 0; i < 6; i++) add('coin', L * f + i * 7, lat + curve * Math.sin((i / 5) * Math.PI));
  for (const f of [0.1, 0.44, 0.7, 0.94]) for (const lat of [-7, 0, 7]) add('box', L * f, lat);
  for (const [f, lat] of [[0.2, -9], [0.33, 9], [0.56, -8], [0.66, 8], [0.8, 1], [0.86, -10]]) add('mine', L * f, lat);
  for (const [f, lat] of [[0.02, 6], [0.24, -6], [0.53, 5], [0.78, 8], [0.97, -5]]) add('ring', L * f, lat);
  return out;
};
