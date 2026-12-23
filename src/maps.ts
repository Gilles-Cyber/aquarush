// Les îles : relief, tracé et ambiance. Données pures.
export type Mode = 'sea' | 'deep' | 'air';
export const MODES: { id: Mode; name: string }[] = [{ id: 'sea', name: 'Sur l’eau' }, { id: 'deep', name: 'Sous l’eau' }, { id: 'air', name: 'Dans le ciel' }];
export type MapId = 'bay' | 'port' | 'wild' | 'future';
export interface Island { x: number; z: number; r: number; h: number }
type RGB = [number, number, number];
export interface Theme {
  sun: RGB; sunColor: RGB; sunPower: number; hemi: number;
  zenith: RGB; horizon: RGB; cloudLit: RGB; cloudDark: RGB; clouds: number; // clouds : seuil, plus bas = plus couvert
  shallow: RGB; mid: RGB; deep: RGB; light: number;
  sand: number; grass: number; jungle: number; rock: number; far: number; trees: number;
}
export interface MapDef {
  id: MapId; name: string; text: string; laps: number; amp: number; islands: Island[]; track: [number, number][];
  gates?: [number, number][]; ramps: [number, number][]; // [fraction du tour, décalage latéral]
  lighthouse?: { x: number; z: number }; arch?: { x: number; z: number; radius: number; tube: number; angle: number };
  reef?: { x0: number; z0: number; x1: number; z1: number; half: number; top: number };
  quays?: { x: number; z: number; w: number; d: number }[]; ships?: { x: number; z: number; angle: number }[];
  /** Point que l'on admire depuis l'accueil, et distance à laquelle on se place. */
  focus: [number, number, number];
  kind: 'tropic' | 'port' | 'storm' | 'future'; theme: Theme;
}
export const MAPS: MapDef[] = [
  {
    id: 'bay', name: 'Îles Tropicales', text: 'Lagon, arche et marée', laps: 3, focus: [-15, 220, 115], amp: 1, kind: 'tropic',
    islands: [{ x: 60, z: 340, r: 230, h: 58 }, { x: -345, z: 80, r: 190, h: 42 }, { x: 350, z: -60, r: 180, h: 34 }, { x: -60, z: -370, r: 200, h: 48 }, { x: 125, z: 95, r: 62, h: 7 }, { x: -140, z: -135, r: 72, h: 16 }],
    track: [[85, -165], [160, -125], [182, -50], [195, 35], [192, 118], [118, 163], [30, 188], [-52, 205], [-86, 150], [-108, 75], [-155, 0], [-222, -68], [-230, -155], [-160, -222], [-60, -205]],
    gates: [[188, -10], [150, 145], [-15, 200], [-86, 150], [-150, 5], [-70, -207]],
    ramps: [[0.16, 5], [0.37, -5], [0.56, 4], [0.75, -5]],
    lighthouse: { x: 5, z: 235 }, arch: { x: -85, z: 150, radius: 21, tube: 6, angle: 0.35 },
    reef: { x0: -98, z0: -136, x1: 38, z1: -128, half: 6, top: 0.2 },
    theme: { sun: [-0.45, 0.42, 0.79], sunColor: [1, 0.94, 0.85], sunPower: 3.1, hemi: 1.5, zenith: [0.012, 0.13, 0.5], horizon: [0.42, 0.68, 0.92], cloudLit: [1.12, 1.07, 1], cloudDark: [0.55, 0.66, 0.8], clouds: 0.5, shallow: [0.05, 0.62, 0.58], mid: [0, 0.255, 0.4], deep: [0.003, 0.1, 0.245], light: 1, sand: 0xf0d9a0, grass: 0x5f9e34, jungle: 0x2c6a2a, rock: 0x877a6b, far: 0x4d7f7a, trees: 420 },
  },
  {
    id: 'port', name: 'Port Moderne', text: 'Grues, cargos et gratte-ciel', laps: 3, focus: [-60, 300, 150], amp: 0.7, kind: 'port', islands: [],
    quays: [{ x: 0, z: 0, w: 200, d: 116 }, { x: 0, z: 350, w: 660, d: 190 }, { x: -60, z: -350, w: 560, d: 160 }, { x: 440, z: 0, w: 150, d: 330 }, { x: -440, z: 10, w: 140, d: 310 }],
    ships: [{ x: -170, z: 240, angle: 0 }, { x: 60, z: -255, angle: 0 }, { x: 352, z: 30, angle: Math.PI / 2 }],
    track: [[0, -150], [90, -165], [170, -195], [250, -165], [268, -80], [205, 0], [235, 80], [240, 150], [150, 182], [60, 140], [-40, 130], [-120, 178], [-220, 176], [-275, 100], [-215, 20], [-262, -70], [-225, -165], [-120, -195]],
    ramps: [[0.1, 4], [0.33, -4], [0.58, 4], [0.84, -4]],
    theme: { sun: [-0.4, 0.5, -0.77], sunColor: [1, 0.95, 0.87], sunPower: 3, hemi: 1.5, zenith: [0.03, 0.17, 0.5], horizon: [0.5, 0.68, 0.86], cloudLit: [1.1, 1.08, 1.04], cloudDark: [0.56, 0.64, 0.75], clouds: 0.46, shallow: [0.06, 0.44, 0.5], mid: [0.01, 0.19, 0.33], deep: [0.006, 0.09, 0.2], light: 0.95, sand: 0x9aa2a8, grass: 0x8f979d, jungle: 0x4c7a3a, rock: 0x868e94, far: 0x7f98ad, trees: 0 },
  },
  {
    id: 'wild', name: 'Océan Sauvage', text: 'Tempête et vagues géantes', laps: 3, focus: [0, 25, 105], amp: 1.9, kind: 'storm',
    islands: [{ x: -250, z: 260, r: 170, h: 62 }, { x: 260, z: 270, r: 165, h: 52 }, { x: 0, z: -310, r: 190, h: 72 }, { x: 0, z: 25, r: 76, h: 26 }, { x: 440, z: -100, r: 120, h: 40 }, { x: -440, z: -120, r: 130, h: 44 }],
    track: [[60, 135], [150, 95], [245, 60], [300, -40], [235, -140], [145, -130], [60, -85], [-60, -85], [-145, -130], [-240, -145], [-300, -50], [-245, 50], [-150, 95], [-60, 135]],
    ramps: [[0.1, 4], [0.45, -4], [0.8, 4]], lighthouse: { x: 0, z: 25 },
    theme: { sun: [0.3, 0.5, -0.8], sunColor: [0.72, 0.82, 1], sunPower: 1.5, hemi: 1.15, zenith: [0.05, 0.08, 0.13], horizon: [0.24, 0.33, 0.42], cloudLit: [0.42, 0.48, 0.55], cloudDark: [0.08, 0.11, 0.17], clouds: 0.22, shallow: [0.08, 0.36, 0.42], mid: [0.02, 0.14, 0.21], deep: [0.008, 0.05, 0.095], light: 0.7, sand: 0x7d7a72, grass: 0x47623a, jungle: 0x28452c, rock: 0x4f5359, far: 0x2f3f48, trees: 120 },
  },
  {
    id: 'future', name: 'Monde Futuriste', text: 'Tours, anneaux et cité volante', laps: 2, focus: [0, 0, 185], amp: 0.65, kind: 'future',
    islands: [{ x: 0, z: 0, r: 150, h: 4 }, { x: -300, z: 120, r: 150, h: 4 }, { x: 290, z: 185, r: 150, h: 4 }, { x: 180, z: -300, r: 150, h: 4 }, { x: -200, z: -290, r: 160, h: 4 }],
    track: [[0, 170], [90, 180], [150, 110], [205, 10], [280, -65], [335, -165], [345, -290], [270, -415], [150, -450], [35, -400], [10, -290], [-10, -185], [-110, -145], [-220, -95], [-335, -65], [-440, 0], [-475, 130], [-420, 250], [-300, 300], [-170, 255], [-85, 190]],
    ramps: [[0.1, 4], [0.3, -4], [0.55, 4], [0.78, -4]],
    theme: { sun: [-0.55, 0.44, 0.71], sunColor: [0.95, 0.97, 1], sunPower: 3, hemi: 1.55, zenith: [0.015, 0.11, 0.55], horizon: [0.36, 0.66, 1], cloudLit: [1.12, 1.12, 1.18], cloudDark: [0.5, 0.62, 0.9], clouds: 0.52, shallow: [0.03, 0.6, 0.78], mid: [0, 0.21, 0.5], deep: [0.004, 0.075, 0.28], light: 1, sand: 0xdfe8f0, grass: 0xc8d8e4, jungle: 0x3f9a86, rock: 0xb4c4d4, far: 0x6f93c4, trees: 90 },
  },
];
export const mapOf = (id: MapId) => MAPS.find((m) => m.id === id) ?? MAPS[0];

/** Ambiance des zones sous-marines : couleur de l'eau, visibilité, lumière diffuse, soleil, obscurité. */
export const DEPTHS: { color: RGB; far: number; hemi: number; sun: number; dark: number }[] = [
  { color: [0.012, 0.34, 0.47], far: 175, hemi: 1.9, sun: 2.3, dark: 0 },
  { color: [0.018, 0.23, 0.2], far: 125, hemi: 1.35, sun: 1.7, dark: 0.15 },
  { color: [0.008, 0.13, 0.31], far: 150, hemi: 1.15, sun: 1.1, dark: 0.4 },
  { color: [0.002, 0.014, 0.05], far: 115, hemi: 0.3, sun: 0.12, dark: 1 },
];
