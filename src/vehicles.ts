// Véhicules et créatures. Les créatures fantastiques sont des inventions propres à Aqua Rush.
import type { Mode } from './maps.ts';

export interface Spec {
  maxSpeed: number; thrust: number; reverse: number; brake: number;
  turnSlow: number; turnFast: number; grip: number; driftGrip: number;
  gravity: number; buoyancy: number; damping: number; jump: number;
  ride: number;   // hauteur au-dessus de l'eau
  slope: number;  // sensibilité à la pente des vagues
  mass: number; radius: number; turbo: number;
  climb: number;  // vitesse verticale en vol ou en plongée
  land?: boolean; // roule sur les plages
  sail?: boolean; // porté par le vent
}
export type VehicleId = 'jetski' | 'boat' | 'dolphin' | 'hover' | 'sail' | 'flyboard' | 'car' | 'orca' | 'ondrak'
  | 'sub' | 'manta' | 'shark' | 'whale' | 'nacrelin' | 'jetpack' | 'plane' | 'bird' | 'rocket' | 'obsidrak';
export interface Vehicle { id: VehicleId; name: string; modes: Mode[]; level: number; text: string; bars: number[]; spec: Spec; beast?: boolean; tint: number }

const base: Spec = {
  maxSpeed: 33, thrust: 15, reverse: 7, brake: 20, turnSlow: 1.75, turnFast: 1.05, grip: 3.4, driftGrip: 1.15,
  gravity: 17, buoyancy: 95, damping: 13, jump: 7.2, ride: 0, slope: 1, mass: 1, radius: 1.2, turbo: 1, climb: 14,
};
const heavy: Partial<Spec> = { maxSpeed: 36, thrust: 12.5, turnSlow: 1.4, turnFast: 0.92, grip: 2.8, driftGrip: 0.95, mass: 2.4, radius: 1.8, climb: 11 };
const agile: Partial<Spec> = { maxSpeed: 32.5, thrust: 18, turnSlow: 2.05, turnFast: 1.28, grip: 4, driftGrip: 1.4, mass: 0.8, climb: 17 };
/** Couleur d'origine (indice dans COLORS) ; bleu par défaut. */
const TINT: Partial<Record<VehicleId, number>> = { jetski: 0, boat: 2, flyboard: 1, jetpack: 1, plane: 2, rocket: 1, bird: 2, sub: 4, ondrak: 0, obsidrak: 5, nacrelin: 1 };
const v = (id: VehicleId, name: string, modes: Mode[], level: number, text: string, bars: number[], spec: Partial<Spec> = {}, beast = false): Vehicle => ({ id, name, modes, level, text, bars, spec: { ...base, ...spec }, beast, tint: TINT[id] ?? 3 });

/** bars : Vitesse, Maniabilité, Accélération, Turbo (0 à 5). */
export const VEHICLES: Vehicle[] = [
  v('jetski', 'Jet-Ski', ['sea'], 1, 'Nerveux et polyvalent.', [3, 3.5, 3.5, 3]),
  v('boat', 'Bateau à moteur', ['sea'], 1, 'Lourd et rapide, il traverse les vagues.', [4.5, 2, 2.5, 3.5], { ...heavy, buoyancy: 60, damping: 11, jump: 6.2, slope: 0.5, turbo: 1.1 }),
  v('dolphin', 'Dauphin', ['sea', 'deep'], 1, 'Joueur et agile, il saute très haut.', [3, 4.2, 3.5, 3], { ...agile, thrust: 16, jump: 9.6, ride: -0.1 }, true),
  v('hover', 'Hoverboard', ['sea'], 2, 'Glisse au-dessus de l’eau, roi des figures.', [3, 4.5, 4, 3], { ...agile, gravity: 15, buoyancy: 55, damping: 10, jump: 8.4, ride: 0.5, slope: 0.7 }),
  v('sail', 'Bateau à voile', ['sea'], 2, 'Dos au vent, il file et remplit son turbo.', [3.8, 2.4, 2.2, 4.5], { ...heavy, maxSpeed: 34, thrust: 12, slope: 0.6, buoyancy: 70, mass: 1.8, turbo: 1.15, sail: true }),
  v('car', 'Aqua-Car', ['sea'], 3, 'Roule sur l’eau et coupe par les plages.', [4, 3, 3.2, 3], { maxSpeed: 34.5, thrust: 14.5, grip: 3.9, slope: 0.75, mass: 1.7, radius: 1.5, jump: 6.6, land: true }),
  v('flyboard', 'Flyboard', ['sea'], 3, 'Perché sur deux jets d’eau.', [3.2, 4, 4.4, 3], { ...agile, maxSpeed: 33, gravity: 14, buoyancy: 40, damping: 9, jump: 9, ride: 2.3, slope: 0.35 }),
  v('orca', 'Orque', ['sea', 'deep'], 4, 'Puissante, elle bouscule tout le monde.', [4.5, 2.6, 3, 3.5], { ...heavy, maxSpeed: 36, thrust: 14, slope: 0.6, jump: 8.4, ride: -0.15 }, true),
  v('ondrak', 'Ondrak', ['sea', 'deep'], 5, 'Serpent des mers aux bois de corail.', [4.6, 3.6, 3.6, 4.5], { maxSpeed: 36, thrust: 16, slope: 0.6, mass: 1.8, radius: 1.5, turbo: 1.2, jump: 8.5 }, true),
  v('sub', 'Sous-marin', ['deep'], 1, 'Stable et confortable, avec son grand hublot.', [3.5, 3, 3, 3.5], { maxSpeed: 34, mass: 2, radius: 1.7 }),
  v('manta', 'Raie manta', ['deep', 'air'], 1, 'Elle plane sous l’eau comme dans le ciel.', [3.2, 4.2, 3.4, 3], { ...agile, maxSpeed: 33, thrust: 16 }, true),
  v('shark', 'Requin', ['deep'], 2, 'Accélérations foudroyantes.', [4, 3.2, 4.4, 3], { maxSpeed: 35, thrust: 19, radius: 1.4 }, true),
  v('whale', 'Baleine', ['deep'], 3, 'Énorme et inarrêtable.', [4.6, 1.8, 2, 4.5], { ...heavy, maxSpeed: 37, thrust: 12, mass: 4, radius: 2.4, turbo: 1.2 }, true),
  v('nacrelin', 'Nacrelin', ['deep'], 4, 'Nautile de nacre propulsé par jets.', [4, 4.4, 4, 4.5], { ...agile, maxSpeed: 35, turbo: 1.2 }, true),
  v('jetpack', 'Jetpack', ['air'], 1, 'Deux réacteurs dans le dos, et c’est parti.', [3, 4.4, 4, 3], { ...agile, climb: 19 }),
  v('plane', 'Avion', ['air'], 1, 'Rapide en ligne droite.', [4.2, 2.8, 3, 3.5], { maxSpeed: 35.5, thrust: 13.5, mass: 2, radius: 1.9, turnFast: 0.98 }),
  v('bird', 'Ara géant', ['air'], 2, 'Coloré et très maniable.', [3.3, 4.6, 3.6, 3], { ...agile, maxSpeed: 33.5, climb: 18 }, true),
  v('rocket', 'Fusée', ['air'], 3, 'La plus rapide, mais elle tourne mal.', [5, 1.8, 4.4, 4], { ...heavy, maxSpeed: 38.5, thrust: 17, mass: 2, radius: 1.5, turbo: 1.1 }),
  v('obsidrak', 'Obsidrak', ['air'], 4, 'Dragon d’obsidienne aux ailes de cristal.', [4.6, 3.6, 3.8, 4.6], { maxSpeed: 36.5, thrust: 16.5, mass: 2.2, radius: 1.9, turbo: 1.2, climb: 16 }, true),
];
export const vehicle = (id: VehicleId) => VEHICLES.find((o) => o.id === id)!;
export const fleet = (mode: Mode) => VEHICLES.filter((o) => o.modes.includes(mode));

export const UPGRADES = ['Vitesse', 'Maniabilité', 'Accélération', 'Turbo'] as const;
export const MAX_UPGRADE = 5;
export function upgraded(s: Spec, u: number[]): Spec {
  const k = (i: number, p = 0.03) => 1 + (u[i] ?? 0) * p;
  return { ...s, maxSpeed: s.maxSpeed * k(0, 0.018), turnSlow: s.turnSlow * k(1), turnFast: s.turnFast * k(1), grip: s.grip * k(1), thrust: s.thrust * k(2, 0.04), turbo: s.turbo * k(3, 0.06) };
}
