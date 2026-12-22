// Progression du joueur : récompenses, niveaux et sauvegarde locale.
import { MAX_UPGRADE, VEHICLES, type VehicleId } from './vehicles.ts';

export const COLORS = [0x6fc400, 0xff5a00, 0xe0182d, 0x1677ff, 0xffc400, 0x8b2be2];
export const COLOR_PRICE = 250;
export const DIFFICULTIES = ['Facile', 'Normal', 'Difficile'];
export interface Save {
  xp: number; coins: number; races: number; vehicle: VehicleId; difficulty: number; muted: boolean;
  upgrades: Record<VehicleId, number[]>; colors: number[]; color: Record<VehicleId, number>;
  best: number | null; stars: boolean[];
}
export const fresh = (): Save => ({
  xp: 0, coins: 0, races: 0, vehicle: 'jetski', difficulty: 0, muted: false,
  upgrades: { jetski: [0, 0, 0, 0], boat: [0, 0, 0, 0], hover: [0, 0, 0, 0] },
  colors: [0], color: { jetski: 0, boat: 0, hover: 0 }, best: null, stars: [false, false, false],
});

const KEY = 'aqua-rush';
export function load(): Save {
  const d = fresh();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    const out = { ...d, ...s, upgrades: { ...d.upgrades, ...s.upgrades }, color: { ...d.color, ...s.color } };
    if (!VEHICLES.some((v) => v.id === out.vehicle && v.level <= levelOf(out.xp).level)) out.vehicle = 'jetski';
    return out;
  } catch { return d; } // sauvegarde illisible ou stockage bloqué : on repart de zéro
}
export function store(s: Save) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible : la partie continue sans sauvegarde */ } }

export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1, need = 100;
  while (xp >= need) { xp -= need; level++; need = 100 + (level - 1) * 40; }
  return { level, into: xp, need };
}
export const TARGET_TIME = 130;
export interface Result { place: number; time: number; coins: number; tricks: number }
export interface Reward { xp: number; coins: number; levelBefore: number; levelAfter: number; unlocked: string[]; stars: boolean[]; record: boolean }

export function applyResult(s: Save, r: Result): Reward {
  const levelBefore = levelOf(s.xp).level, i = r.place - 1, k = 1 + s.difficulty * 0.25;
  const xp = Math.round(([120, 95, 80, 65, 55, 45][i] + Math.min(r.tricks, 10) * 3) * k);
  const coins = Math.round([200, 150, 120, 90, 70, 50][i] * k) + r.coins * 2;
  s.xp += xp; s.coins += coins; s.races++;
  const record = s.best === null || r.time < s.best;
  if (record) s.best = r.time;
  const stars = [r.place <= 3, r.time <= TARGET_TIME, r.tricks >= 3];
  s.stars = s.stars.map((v, j) => v || stars[j]);
  const levelAfter = levelOf(s.xp).level;
  return { xp, coins, levelBefore, levelAfter, stars, record, unlocked: VEHICLES.filter((v) => v.level > levelBefore && v.level <= levelAfter).map((v) => v.name) };
}
export const upgradePrice = (level: number) => 120 + level * 110;
export function buyUpgrade(s: Save, i: number): boolean {
  const u = s.upgrades[s.vehicle], p = upgradePrice(u[i]);
  if (u[i] >= MAX_UPGRADE || s.coins < p) return false;
  s.coins -= p; u[i]++;
  return true;
}
export function pickColor(s: Save, c: number): boolean {
  if (!s.colors.includes(c)) { if (s.coins < COLOR_PRICE) return false; s.coins -= COLOR_PRICE; s.colors.push(c); }
  s.color[s.vehicle] = c;
  return true;
}
