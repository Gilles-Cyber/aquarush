export interface Spec {
  maxSpeed: number; thrust: number; reverse: number; brake: number;
  turnSlow: number; turnFast: number; grip: number; driftGrip: number;
  gravity: number; buoyancy: number; damping: number; jump: number;
  ride: number;   // hauteur au-dessus de l'eau
  slope: number;  // sensibilité à la pente des vagues
  mass: number; radius: number; turbo: number;
}
export type VehicleId = 'jetski' | 'boat' | 'hover';
export interface Vehicle { id: VehicleId; name: string; level: number; text: string; bars: number[]; spec: Spec }

const base: Spec = {
  maxSpeed: 33, thrust: 15, reverse: 7, brake: 20, turnSlow: 1.75, turnFast: 1.05, grip: 3.4, driftGrip: 1.15,
  gravity: 17, buoyancy: 95, damping: 13, jump: 7.2, ride: 0, slope: 1, mass: 1, radius: 1.2, turbo: 1,
};
/** bars : Vitesse, Maniabilité, Accélération, Turbo (0 à 5). */
export const VEHICLES: Vehicle[] = [
  { id: 'jetski', name: 'Jet-ski', level: 1, text: 'Nerveux et polyvalent.', bars: [3, 3.5, 3.5, 3], spec: base },
  {
    id: 'boat', name: 'Bateau à moteur', level: 3, text: 'Lourd et rapide, il traverse les vagues.', bars: [4.5, 2, 2.5, 3.5],
    spec: { ...base, maxSpeed: 36.5, thrust: 12.5, turnSlow: 1.4, turnFast: 0.9, grip: 2.7, driftGrip: 0.95, buoyancy: 60, damping: 11, jump: 6.2, slope: 0.5, mass: 2.4, radius: 1.7, turbo: 1.1 },
  },
  {
    id: 'hover', name: 'Hoverboard', level: 5, text: 'Glisse au-dessus de l’eau, roi des figures.', bars: [3, 4.5, 4, 3],
    spec: { ...base, maxSpeed: 32.5, thrust: 18, turnSlow: 2.05, turnFast: 1.28, grip: 4, driftGrip: 1.4, gravity: 15, buoyancy: 55, damping: 10, jump: 8.4, ride: 0.5, slope: 0.7, mass: 0.7, radius: 1 },
  },
];
export const vehicle = (id: VehicleId) => VEHICLES.find((v) => v.id === id)!;

export const UPGRADES = ['Vitesse', 'Maniabilité', 'Accélération', 'Turbo'] as const;
export const MAX_UPGRADE = 5;
export function upgraded(s: Spec, u: number[]): Spec {
  const k = (i: number, p = 0.03) => 1 + (u[i] ?? 0) * p;
  return { ...s, maxSpeed: s.maxSpeed * k(0, 0.018), turnSlow: s.turnSlow * k(1), turnFast: s.turnFast * k(1), grip: s.grip * k(1), thrust: s.thrust * k(2, 0.04), turbo: s.turbo * k(3, 0.06) };
}
