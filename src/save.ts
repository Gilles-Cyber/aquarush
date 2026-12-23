// Progression du joueur : récompenses, niveaux et sauvegarde locale.
import { MAPS, MODES, type MapId, type Mode } from './maps.ts';
import { LAPS, TRACK_LENGTH } from './track.ts';
import { MAX_UPGRADE, VEHICLES, vehicle, type VehicleId } from './vehicles.ts';

export const COLORS = [0x6fc400, 0xff5a00, 0xe0182d, 0x1677ff, 0xffc400, 0x8b2be2];
export const COLOR_PRICE = 250;
export const DIFFICULTIES = ['Facile', 'Normal', 'Difficile'];
export interface Save {
  xp: number; coins: number; races: number; mode: Mode; map: MapId; vehicles: Record<Mode, VehicleId>; difficulty: number; muted: boolean;
  upgrades: Partial<Record<VehicleId, number[]>>; colors: number[]; color: Partial<Record<VehicleId, number>>;
  /** Record et étoiles par île et par mode, clé « île-mode ». */
  best: Record<string, number>; stars: Record<string, boolean[]>;
}
export const fresh = (): Save => ({
  xp: 0, coins: 0, races: 0, mode: 'sea', map: 'bay', vehicles: { sea: 'jetski', deep: 'sub', air: 'jetpack' }, difficulty: 0, muted: false,
  upgrades: {}, colors: [0], color: {}, best: {}, stars: {},
});
export const slot = (s: Save) => `${s.map}-${s.mode}`;
export const current = (s: Save) => vehicle(s.vehicles[s.mode]);
export const upgradesOf = (s: Save) => (s.upgrades[s.vehicles[s.mode]] ??= [0, 0, 0, 0]);
export const colorOf = (s: Save) => s.color[s.vehicles[s.mode]] ?? current(s).tint;
/** La couleur d'origine d'un véhicule est toujours offerte. */
export const ownsColor = (s: Save, c: number) => c === current(s).tint || s.colors.includes(c);
export const starsOf = (s: Save, key = slot(s)) => s.stars[key] ?? [false, false, false];

const KEY = 'aqua-rush';
export function load(): Save {
  const d = fresh();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    const out: Save = { ...d, ...s, upgrades: { ...s.upgrades }, color: { ...s.color }, vehicles: { ...d.vehicles, ...s.vehicles } };
    // Première version du jeu : un seul record et une seule liste d'étoiles
    if (typeof out.best !== 'object' || out.best === null) out.best = typeof s.best === 'number' ? { 'bay-sea': s.best } : {};
    if (Array.isArray(out.stars)) out.stars = { 'bay-sea': out.stars as unknown as boolean[] };
    if (!MAPS.some((m) => m.id === out.map)) out.map = d.map;
    if (!MODES.some((m) => m.id === out.mode)) out.mode = d.mode;
    const level = levelOf(out.xp).level;
    for (const m of ['sea', 'deep', 'air'] as const) if (!VEHICLES.some((v) => v.id === out.vehicles[m] && v.level <= level && v.modes.includes(m))) out.vehicles[m] = d.vehicles[m];
    return out;
  } catch { return d; } // sauvegarde illisible ou stockage bloqué : on repart de zéro
}
export function store(s: Save) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible : la partie continue sans sauvegarde */ } }

export function levelOf(xp: number): { level: number; into: number; need: number } {
  let level = 1, need = 100;
  while (xp >= need) { xp -= need; level++; need = 100 + (level - 1) * 40; }
  return { level, into: xp, need };
}
/** Temps à battre pour la 2e étoile, selon la longueur du circuit chargé. */
export const targetTime = () => Math.round((TRACK_LENGTH * LAPS) / 30.6);
export interface Result { place: number; time: number; coins: number; tricks: number }
export interface Reward { xp: number; coins: number; levelBefore: number; levelAfter: number; unlocked: string[]; stars: boolean[]; record: boolean }

export function applyResult(s: Save, r: Result): Reward {
  const levelBefore = levelOf(s.xp).level, i = r.place - 1, k = 1 + s.difficulty * 0.25;
  const xp = Math.round(([120, 95, 80, 65, 55, 45][i] + Math.min(r.tricks, 10) * 3) * k);
  const coins = Math.round([200, 150, 120, 90, 70, 50][i] * k) + r.coins * 2;
  s.xp += xp; s.coins += coins; s.races++;
  const key = slot(s), record = !(r.time >= s.best[key]);
  if (record) s.best[key] = r.time;
  const stars = [r.place <= 3, r.time <= targetTime(), s.mode === 'sea' ? r.tricks >= 3 : r.coins >= 25];
  s.stars[key] = starsOf(s).map((v, j) => v || stars[j]);
  const levelAfter = levelOf(s.xp).level;
  return { xp, coins, levelBefore, levelAfter, stars, record, unlocked: VEHICLES.filter((v) => v.level > levelBefore && v.level <= levelAfter).map((v) => v.name) };
}
export const upgradePrice = (level: number) => 120 + level * 110;
export function buyUpgrade(s: Save, i: number): boolean {
  const u = upgradesOf(s), p = upgradePrice(u[i]);
  if (u[i] >= MAX_UPGRADE || s.coins < p) return false;
  s.coins -= p; u[i]++;
  return true;
}
export function pickColor(s: Save, c: number): boolean {
  if (!ownsColor(s, c)) { if (s.coins < COLOR_PRICE) return false; s.coins -= COLOR_PRICE; s.colors.push(c); }
  s.color[s.vehicles[s.mode]] = c;
  return true;
}
