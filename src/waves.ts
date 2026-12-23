// Une seule définition des vagues, lue par la physique (JS) et par le shader (GLSL généré).
import { groundHeight } from './terrain.ts';

const G = 9.81;
const MEAN = 0.46576; // moyenne de exp(sin(x) - 1) : recentre la surface autour de y = 0

const WAVES = [
  { angle: 0.35, length: 64, amp: 0.85 },
  { angle: 1.15, length: 41, amp: 0.5 },
  { angle: -0.45, length: 26, amp: 0.3 },
  { angle: 2.0, length: 15, amp: 0.13 },
  { angle: 0.8, length: 8.5, amp: 0.06 },
].map(({ angle, length, amp }) => {
  const k = (2 * Math.PI) / length;
  return { dx: Math.sin(angle), dz: Math.cos(angle), k, w: Math.sqrt(G * k), a: amp * 2 };
});

/** Marée et force de la houle, commun à la physique et au rendu. */
export const sea = { tide: 0, amp: 1 };

export interface WaveSample { h: number; gx: number; gz: number; dt: number }

/** Les vagues s'aplatissent sur les hauts-fonds. */
export function shoreFactor(depth: number): number {
  const t = Math.min(Math.max((depth - 0.2) / 6.8, 0), 1);
  return 0.12 + 0.88 * t * t * (3 - 2 * t);
}

export function sampleWaves(x: number, z: number, t: number, out: WaveSample): WaveSample {
  const f = shoreFactor(sea.tide - groundHeight(x, z)) * sea.amp;
  let h = 0, gx = 0, gz = 0, dt = 0;
  for (const w of WAVES) {
    const p = (w.dx * x + w.dz * z) * w.k - t * w.w;
    const e = Math.exp(Math.sin(p) - 1) * w.a;
    const d = e * Math.cos(p);
    h += e - MEAN * w.a;
    gx += d * w.k * w.dx;
    gz += d * w.k * w.dz;
    dt -= d * w.w;
  }
  out.h = h * f + sea.tide; out.gx = gx * f; out.gz = gz * f; out.dt = dt * f;
  return out;
}

const f = (n: number) => n.toFixed(6);
export const WAVES_GLSL = /* glsl */ `
float shoreFactor(float depth) { return 0.12 + 0.88 * smoothstep(0.2, 7.0, depth); }
// x : hauteur, yz : pente
vec3 waves(vec2 p, float t) {
  vec3 o = vec3(0.0); float ph, e;
${WAVES.map((w) => `  ph = dot(vec2(${f(w.dx)}, ${f(w.dz)}), p) * ${f(w.k)} - t * ${f(w.w)}; e = exp(sin(ph) - 1.0) * ${f(w.a)};
  o += vec3(e - ${f(MEAN * w.a)}, e * cos(ph) * ${f(w.k)} * vec2(${f(w.dx)}, ${f(w.dz)}));`).join('\n')}
  return o;
}`;
