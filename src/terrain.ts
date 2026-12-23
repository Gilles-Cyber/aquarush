// Relief du monde, sans dépendance à Three.js : utilisé par la physique, le rendu et les tests.
import { MAPS, type MapDef, type Mode } from './maps.ts';
import { TRACK, TRACK_LENGTH, loadTrack, zoneWeights } from './track.ts';

export const MAP_SIZE = 1200;
export const MAP_RES = 401;
export const WORLD_RADIUS = 560;
/** Île chargée et profondeur du large. */
export let MAP: MapDef = MAPS[0], SEA_FLOOR = -14;
/** Obstacles circulaires (piliers de l'arche). */
export const COLLIDERS: { x: number; z: number; r: number }[] = [];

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

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Distance au circuit et point le plus proche, calculés seulement autour du tracé (au-delà : infini). */
function trackField(reach: number) {
  const dist = new Float32Array(MAP_RES * MAP_RES).fill(1e9), index = new Int16Array(dist.length), r = Math.ceil(reach / CELL);
  TRACK.forEach((p, n) => {
    const ci = Math.round((p.x + MAP_SIZE / 2) / CELL), cj = Math.round((p.z + MAP_SIZE / 2) / CELL);
    for (let j = Math.max(0, cj - r); j <= Math.min(MAP_RES - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(MAP_RES - 1, ci + r); i++) {
      const k = j * MAP_RES + i, dx = i * CELL - MAP_SIZE / 2 - p.x, dz = j * CELL - MAP_SIZE / 2 - p.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d < dist[k]) { dist[k] = d; index[k] = n; }
    }
  });
  return { dist, index };
}

function rawHeight(x: number, z: number, d: number, n: number, deep: boolean): number {
  let best = SEA_FLOOR;
  const warp = (fbm(x * 0.014 + 50, z * 0.014 + 50) - 0.5) * 0.55;
  for (const i of MAP.islands) {
    const e = Math.hypot(x - i.x, z - i.z) / i.r + warp;
    if (e >= 1) continue;
    let h: number;
    if (e > 0.7) h = lerp(0, SEA_FLOOR, (e - 0.7) / 0.3);
    else if (e > 0.58) h = lerp(2.6, 0, (e - 0.58) / 0.12);
    else {
      const t = 1 - Math.max(e, 0) / 0.58;
      h = MAP.kind === 'future' ? 2.6 + Math.min(1, t * 6) * 1.2 : 2.6 + (i.h - 2.6) * t * (0.45 + 1.1 * fbm(x * 0.03, z * 0.03)) * (0.6 + 0.4 * t);
    }
    best = Math.max(best, h);
  }
  for (const q of MAP.quays ?? []) { // quais aux bords droits
    const e = Math.hypot(Math.max(Math.abs(x - q.x) - q.w / 2, 0), Math.max(Math.abs(z - q.z) - q.d / 2, 0));
    if (e < 6) best = Math.max(best, lerp(3.2, SEA_FLOOR, e / 6));
  }
  if (deep) {
    if (best < -8) best += (fbm(x * 0.04, z * 0.04) - 0.5) * 9; // dunes
    if (d > 78) return best;
    // Le fond suit le parcours : jardin en terrasses, puis canyon dans les abysses
    const p = TRACK[n], w = zoneWeights(p.s / TRACK_LENGTH), v = fbm(x * 0.05 + 9, z * 0.05 + 9);
    const side = Math.min(p.y + w[0] * (-7 + 7 * v) + w[1] * (-8 + 4 * v) + w[2] * (-9 + 3 * v) + w[3] * (4 + 24 * v), -3.5);
    return lerp(p.y - 9 + (v - 0.5) * 3, lerp(side, best, smooth(50, 78, d)), smooth(14, 44, d));
  }
  const R = MAP.reef;
  if (R) {
    const dx = R.x1 - R.x0, dz = R.z1 - R.z0, t = clamp01(((x - R.x0) * dx + (z - R.z0) * dz) / (dx * dx + dz * dz));
    const reef = Math.hypot(x - R.x0 - t * dx, z - R.z0 - t * dz);
    if (reef < R.half + 16) best = Math.max(best, reef < R.half ? R.top : lerp(R.top, SEA_FLOOR, (reef - R.half) / 16));
  }
  // Chenal : le circuit reste toujours navigable
  return best > -4.5 && d < 34 ? Math.min(best, lerp(-4.5, best, clamp01((d - 17) / 17))) : best;
}

/** Grille partagée par la physique et la carte graphique : les deux lisent les mêmes valeurs. */
export const heights = new Float32Array(MAP_RES * MAP_RES);
const CELL = MAP_SIZE / (MAP_RES - 1);

export function loadMap(map: MapDef, mode: Mode) {
  MAP = map; SEA_FLOOR = mode === 'deep' ? -50 : -14;
  loadTrack(map, mode);
  COLLIDERS.length = 0;
  const A = map.arch;
  if (A) for (const s of [-1, 1]) COLLIDERS.push({ x: A.x + s * A.radius * Math.cos(A.angle), z: A.z - s * A.radius * Math.sin(A.angle), r: A.tube + 1.5 });
  for (const q of map.ships ?? []) for (let i = -4; i <= 4; i++) COLLIDERS.push({ x: q.x + Math.cos(q.angle) * i * 11, z: q.z - Math.sin(q.angle) * i * 11, r: 9 });
  const deep = mode === 'deep', near = trackField(deep ? 79 : 35);
  for (let j = 0; j < MAP_RES; j++) for (let i = 0; i < MAP_RES; i++) heights[j * MAP_RES + i] = rawHeight(i * CELL - MAP_SIZE / 2, j * CELL - MAP_SIZE / 2, near.dist[j * MAP_RES + i], near.index[j * MAP_RES + i], deep);
}

export function groundHeight(x: number, z: number): number {
  const max = MAP_RES - 1.001;
  const u = Math.min(Math.max((x + MAP_SIZE / 2) / CELL, 0), max);
  const v = Math.min(Math.max((z + MAP_SIZE / 2) / CELL, 0), max);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const k = j * MAP_RES + i;
  return lerp(lerp(heights[k], heights[k + 1], fu), lerp(heights[k + MAP_RES], heights[k + MAP_RES + 1], fu), fv);
}

loadMap(MAPS[0], 'sea');
