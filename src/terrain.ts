// Relief du monde, sans dépendance à Three.js : utilisé par la physique, le rendu et les tests.
import { TRACK } from './track.ts';

export const MAP_SIZE = 1200;
export const MAP_RES = 401;
export const SEA_FLOOR = -14;
export const WORLD_RADIUS = 560;

interface Island { x: number; z: number; r: number; h: number }
export const ISLANDS: Island[] = [
  { x: 60, z: 340, r: 230, h: 58 },
  { x: -345, z: 80, r: 190, h: 42 },
  { x: 350, z: -60, r: 180, h: 34 },
  { x: -60, z: -370, r: 200, h: 48 },
  { x: 125, z: 95, r: 62, h: 7 },
  { x: -140, z: -135, r: 72, h: 16 },
];
export const LIGHTHOUSE = { x: 5, z: 235 };
/** Barre de récif : infranchissable à marée basse, raccourci à marée haute. */
export const REEF = { x0: -98, z0: -136, x1: 38, z1: -128, half: 6, top: 0.2 };
export const ARCH = { x: -85, z: 150, radius: 21, tube: 6, angle: 0.35 };

/** Obstacles circulaires (piliers de l'arche). */
export const COLLIDERS = [-1, 1].map((s) => ({
  x: ARCH.x + s * ARCH.radius * Math.cos(ARCH.angle),
  z: ARCH.z - s * ARCH.radius * Math.sin(ARCH.angle),
  r: ARCH.tube + 1.5,
}));

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm(x: number, y: number): number {
  return noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.17;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function rawHeight(x: number, z: number): number {
  let best = SEA_FLOOR;
  const warp = (fbm(x * 0.014 + 50, z * 0.014 + 50) - 0.5) * 0.55;
  for (const i of ISLANDS) {
    const d = Math.hypot(x - i.x, z - i.z) / i.r + warp;
    let h: number;
    if (d >= 1) continue;
    if (d > 0.7) h = lerp(0, SEA_FLOOR, (d - 0.7) / 0.3);
    else if (d > 0.58) h = lerp(2.6, 0, (d - 0.58) / 0.12);
    else {
      const t = 1 - Math.max(d, 0) / 0.58;
      h = 2.6 + (i.h - 2.6) * t * (0.45 + 1.1 * fbm(x * 0.03, z * 0.03)) * (0.6 + 0.4 * t);
    }
    best = Math.max(best, h);
  }
  const R = REEF, dx = R.x1 - R.x0, dz = R.z1 - R.z0;
  const t = Math.min(1, Math.max(0, ((x - R.x0) * dx + (z - R.z0) * dz) / (dx * dx + dz * dz)));
  const reef = Math.hypot(x - R.x0 - t * dx, z - R.z0 - t * dz);
  if (reef < R.half + 16) best = Math.max(best, reef < R.half ? R.top : lerp(R.top, SEA_FLOOR, (reef - R.half) / 16));
  // Chenal : le circuit reste toujours navigable
  if (best > -4.5) {
    let d = 1e9;
    for (const p of TRACK) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
    d = Math.sqrt(d);
    if (d < 34) best = Math.min(best, lerp(-4.5, best, Math.max(0, (d - 17) / 17)));
  }
  return best;
}

/** Grille partagée par la physique et la carte graphique : les deux lisent les mêmes valeurs. */
export const heights = new Float32Array(MAP_RES * MAP_RES);
const CELL = MAP_SIZE / (MAP_RES - 1);
for (let j = 0; j < MAP_RES; j++)
  for (let i = 0; i < MAP_RES; i++)
    heights[j * MAP_RES + i] = rawHeight(i * CELL - MAP_SIZE / 2, j * CELL - MAP_SIZE / 2);

export function groundHeight(x: number, z: number): number {
  const max = MAP_RES - 1.001;
  const u = Math.min(Math.max((x + MAP_SIZE / 2) / CELL, 0), max);
  const v = Math.min(Math.max((z + MAP_SIZE / 2) / CELL, 0), max);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const k = j * MAP_RES + i;
  return lerp(lerp(heights[k], heights[k + 1], fu), lerp(heights[k + MAP_RES], heights[k + MAP_RES + 1], fu), fv);
}
