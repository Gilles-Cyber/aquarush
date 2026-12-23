// Véhicules, animaux et créatures, construits par code (avant +Z). Les créatures fantastiques sont des inventions d'Aqua Rush.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ski } from './physics.ts';
import type { VehicleId } from './vehicles.ts';
import { paint } from './world.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Coque lissée entre des sections : [z, demi-largeur, quille, flanc, pont, crête]. */
function loft(sections: number[][]): THREE.BufferGeometry {
  const ring = ([z, w, keel, side, deck, ridge]: number[]) => [
    [0, keel], [w * 0.72, (keel + side) / 2 - 0.03], [w, side], [w * 0.86, deck], [w * 0.4, ridge], [0, ridge],
    [-w * 0.4, ridge], [-w * 0.86, deck], [-w, side], [-w * 0.72, (keel + side) / 2 - 0.03],
  ].map(([x, y]) => [x, y, z]);
  const rings = sections.map(ring), n = 10, pos: number[] = [];
  const tri = (...p: number[][]) => p.forEach((v) => pos.push(...v));
  for (let s = 0; s < rings.length - 1; s++) for (let i = 0; i < n; i++) {
    const a = rings[s][i], b = rings[s][(i + 1) % n], c = rings[s + 1][i], d = rings[s + 1][(i + 1) % n];
    tri(a, b, c); tri(b, d, c);
  }
  const back = rings[0];
  for (let i = 1; i < n - 1; i++) tri(back[0], back[i + 1], back[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return toCreasedNormals(g, 0.62); // surfaces lisses, arêtes nettes
}

/** Corps lisse d'animal ou de fuselage : [z, hauteur, demi-largeur, demi-hauteur]. */
function tube(S: number[][], n = 14): THREE.BufferGeometry {
  const pos: number[] = [], index: number[] = [];
  S.forEach(([z, y, rx, ry], s) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, j = (i + 1) % n;
      pos.push(Math.cos(a) * rx, y + Math.sin(a) * ry, z);
      if (s < S.length - 1) index.push(s * n + i, s * n + j, (s + 1) * n + i, s * n + j, (s + 1) * n + j, (s + 1) * n + i);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
}
type G = THREE.BufferGeometry;
const fin = (pts: number[][], k = 1, th = 0.06): G => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x * k, y * k))), { depth: th, bevelEnabled: false }).translate(0, 0, -th / 2);
const flat = (g: G) => g.rotateX(Math.PI / 2);     // (x, y) devient (droite, avant)
const upright = (g: G) => g.rotateY(-Math.PI / 2); // (x, y) devient (avant, haut)
const ball = (r: number, x: number, y: number, z: number): G => new THREE.SphereGeometry(r, 12, 9).translate(x, y, z);
const spike = (r: number, h: number, dir: THREE.Vector3, at: THREE.Vector3, n = 6): G => new THREE.ConeGeometry(r, h, n).translate(0, h / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize())).translate(at.x, at.y, at.z);
const mix = (a: number, b: number, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();
const FLUKE = [[0, 0.15], [1, -0.45], [0.85, -0.62], [0, -0.25], [-0.85, -0.62], [-1, -0.45]];
const DORSAL = [[0.45, 0], [-0.25, 0.8], [-0.4, 0.75], [-0.35, 0]];

export interface VehicleModel { root: THREE.Group; size: number; update(ski: Ski, dt: number, t: number): void; dispose(): void }

const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.08, side: THREE.DoubleSide });
const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 vN, vV; varying float vY; void main(){ vec4 m = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-m.xyz); vY = position.y; gl_Position = projectionMatrix*m; }',
  fragmentShader: 'varying vec3 vN, vV; varying float vY; void main(){ float f = pow(1.-abs(dot(vN,vV)),2.2); gl_FragColor = vec4(vec3(.15,.65,1.)*(f*1.3+.07+.08*step(.9,fract(vY*5.))),1.); }',
});
/** Flammes des réacteurs : bleues au centre, violettes sur les côtés. */
const flame = (r: number, g: number, b: number) => new THREE.ShaderMaterial({
  uniforms: { uC: { value: new THREE.Vector3(r, g, b) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: 'varying float vK; void main(){ vK = 1.+position.z/2.4; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying float vK; uniform vec3 uC; void main(){ float k = clamp(vK,0.,1.); gl_FragColor = vec4(uC*pow(k,1.4)*1.7 + vec3(.9)*pow(k,7.),1.); }',
});
const BLUE = flame(0.05, 0.5, 1.2), VIOLET = flame(0.75, 0.1, 1.15);

const rageMat = shieldMat.clone(); rageMat.fragmentShader = shieldMat.fragmentShader.replace('vec3(.15,.65,1.)', 'vec3(.7,.3,.03)');
const BLACK = 0x14171d, SUIT = 0x1b2430, GLASS = 0x0b1526;

/** Assemble des formes colorées ; une seule géométrie par partie mobile pour limiter les appels de rendu. */
class Part extends THREE.Group {
  private list: THREE.BufferGeometry[] = [];
  put(g: THREE.BufferGeometry, color: number, place?: (g: THREE.BufferGeometry) => void) {
    place?.(g);
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    this.list.push(paint(n, color));
    return this;
  }
  limb(a: THREE.Vector3, b: THREE.Vector3, r: number, color: number) {
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()), m = a.clone().lerp(b, 0.5);
    return this.put(new THREE.CapsuleGeometry(r, a.distanceTo(b), 3, 8), color, (g) => { g.applyQuaternion(q); g.translate(m.x, m.y, m.z); });
  }
  bake(shadow: boolean) {
    if (!this.list.length) return this;
    const mesh = new THREE.Mesh(mergeGeometries(this.list)!, skin);
    mesh.castShadow = mesh.receiveShadow = shadow;
    this.add(mesh);
    this.list = [];
    return this;
  }
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Pilote : combinaison sombre à liserés de couleur, casque noir à visière bleue. */
function rider(accent: number, seated: boolean): { legs: (p: Part, dy: number, dz: number, wide: number) => void; torso: Part; head: Part } {
  const torso = new Part(), head = new Part();
  torso.limb(V(0, 0.06, 0), V(0, 0.5, 0.2), 0.19, SUIT).limb(V(0, 0.3, 0.12), V(0, 0.46, 0.19), 0.212, 0x26303e).put(new THREE.TorusGeometry(0.2, 0.022, 6, 18).rotateX(1.2).translate(0, 0.3, 0.115), accent);
  for (const s of [-1, 1]) {
    if (seated) torso.limb(V(s * 0.22, 0.52, 0.22), V(s * 0.42, 0.3, 0.48), 0.075, 0x26303e).limb(V(s * 0.42, 0.3, 0.48), V(s * 0.38, 0.2, 0.9), 0.06, SUIT);
    else torso.limb(V(s * 0.24, 0.52, 0.2), V(s * 0.6, 0.38, 0.2), 0.075, 0x26303e).limb(V(s * 0.6, 0.38, 0.2), V(s * 0.86, 0.5, 0.4), 0.06, SUIT);
    torso.put(new THREE.SphereGeometry(0.1, 10, 8), accent, (g) => g.translate(s * 0.24, 0.53, 0.2));
  }
  head.position.set(0, 0.76, seated ? 0.34 : 0.26);
  head.put(new THREE.SphereGeometry(0.175, 16, 12), 0x12161d, (g) => g.scale(1, 1.05, 1.15))
    .put(new THREE.SphereGeometry(0.178, 16, 8, 0, Math.PI, 1.0, 0.8), 0x2f7fc4, (g) => { g.scale(1, 1.05, 1.17); g.translate(0, 0, 0.012); })
    .put(box(0.05, 0.03, 0.34), accent, (g) => g.translate(0, 0.18, -0.02));
  torso.add(head);
  return {
    torso, head,
    legs: (p, dy, dz, w) => { for (const s of [-1, 1]) p.limb(V(s * 0.17, 0.74 + dy, -0.55 + dz), V(s * 0.38 * w, 0.7 + dy, dz), 0.105, SUIT).limb(V(s * 0.38 * w, 0.68 + dy, dz), V(s * 0.42 * w, 0.34 + dy, -0.36 + dz), 0.085, SUIT).limb(V(s * 0.42 * w, 0.29 + dy, -0.38 + dz), V(s * 0.42 * w, 0.28 + dy, -0.16 + dz), 0.07, accent); },
  };
}

const STANDING: VehicleId[] = ['hover', 'flyboard', 'jetpack'];

export function createVehicleModel(id: VehicleId, color: number, accent: number, shadow: boolean, wild = false): VehicleModel {
  const root = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group(), hull = new Part();
  root.rotation.order = 'YXZ';
  pivot.position.y = 0.55; body.position.y = -0.55;
  root.add(pivot); pivot.add(body); body.add(hull);
  const man = rider(mix(color, 0xffffff, 0.15), !STANDING.includes(id)), torso = man.torso, bars = new Part(), jets: THREE.Vector3[] = [];
  let seat = V(0, 0.74, -0.55), size = 1.75, idle = 0, down = false;
  const tail = new Part(), wings: { part: Part; side: number; amp: number; phase: number }[] = [], chain: Part[] = [], spin = new Part();
  let tailAxis: 'x' | 'y' = 'x', beat = 5;
  body.add(torso, bars, tail, spin);
  /** Selle : place le pilote et ses jambes sur une monture. */
  const ride = (y: number, z: number, wide = 1.1) => {
    seat = V(0, y, z);
    if (wild) return;
    man.legs(hull, y - 0.74, z + 0.55, wide);
    hull.put(tube([[z - 0.42, y - 0.12, 0.1, 0.03], [z - 0.3, y - 0.12, 0.3, 0.1], [z + 0.25, y - 0.12, 0.3, 0.1], [z + 0.4, y - 0.12, 0.1, 0.03]]), accent);
  };
  const addWing = (side: number, x: number, y: number, z: number, amp: number, phase: number, build: (p: Part) => void) => {
    const part = new Part(); part.position.set(side * x, y, z); build(part); body.add(part); wings.push({ part, side, amp, phase });
  };
  /** Corps de cétacé ou de requin, avec sa queue articulée. */
  const fish = (L: number, R: number, y: number, top: number, belly: number, flukes = true) => {
    const P = [[-0.44, 0.24], [-0.3, 0.56], [-0.12, 0.9], [0.08, 1], [0.26, 0.86], [0.39, 0.56], [0.46, 0.3], [0.5, 0.05]];
    hull.put(tube(P.map(([z, k]) => [z * L, y, k * R, k * R])), top).put(tube(P.map(([z, k]) => [z * L * 0.99, y - 0.12 * R, k * R * 0.94, k * R * 0.94])), belly);
    for (const s of [-1, 1]) hull.put(ball(0.05 + R * 0.05, s * R * 0.62, y + R * 0.1, L * 0.37), 0x0a0d12).put(ball(0.02 + R * 0.015, s * R * 0.69, y + R * 0.15, L * 0.385), 0xffffff);
    tail.position.set(0, y, -0.43 * L);
    tail.put(tube([[-0.16 * L, 0, R * 0.09, R * 0.12], [-0.08 * L, 0, R * 0.15, R * 0.17], [0.02 * L, 0, R * 0.26, R * 0.26]]), top)
      .put(flukes ? flat(fin(FLUKE, L * 0.19, 0.08)).translate(0, 0, -0.14 * L) : upright(fin(FLUKE.map(([a, c]) => [c, a > 0 ? a : a * 0.65]), L * 0.21, 0.08)).translate(0, 0, -0.13 * L), top);
    tailAxis = flukes ? 'x' : 'y';
    for (const s of [-1, 1]) addWing(s, R * 0.75, y - R * 0.35, L * 0.13, 0.12, 0, (p) => p.put(flat(fin([[0, 0.25], [s * 1, -0.45], [s * 0.85, -0.6], [0, -0.3]], L * 0.17, 0.07)), top));
  };

  if (id === 'jetski') {
    hull.put(loft([[-1.55, 0.52, -0.2, 0.08, 0.16, 0.18], [-0.9, 0.6, -0.26, 0.08, 0.2, 0.22], [0.2, 0.6, -0.26, 0.12, 0.26, 0.28], [1.0, 0.47, -0.16, 0.22, 0.36, 0.38], [1.6, 0.22, 0.08, 0.34, 0.42, 0.44], [1.86, 0.03, 0.3, 0.4, 0.43, 0.44]]), BLACK)
      .put(loft([[-1.5, 0.4, 0.12, 0.2, 0.3, 0.33], [-0.8, 0.46, 0.12, 0.24, 0.36, 0.4], [0.1, 0.5, 0.14, 0.32, 0.5, 0.56], [0.65, 0.47, 0.2, 0.42, 0.66, 0.78], [1.15, 0.32, 0.3, 0.46, 0.6, 0.66], [1.72, 0.06, 0.4, 0.46, 0.48, 0.5]]), color)
      .put(loft([[-1.35, 0.17, 0.3, 0.44, 0.52, 0.55], [-0.75, 0.2, 0.36, 0.5, 0.6, 0.62], [-0.1, 0.17, 0.42, 0.56, 0.66, 0.68], [0.3, 0.12, 0.5, 0.6, 0.68, 0.7]]), BLACK)
      .put(new THREE.PlaneGeometry(0.62, 0.4), GLASS, (g) => g.rotateX(-0.95).translate(0, 0.92, 0.72))
      .put(new THREE.CylinderGeometry(0.15, 0.19, 0.3, 12), 0x3a404c, (g) => g.rotateX(Math.PI / 2).translate(0, 0, -1.62));
    for (const s of [-1, 1]) hull.put(box(0.05, 0.15, 1.5), accent, (g) => g.rotateZ(s * 0.35).rotateX(-0.08).translate(s * 0.53, 0.25, -0.25));
    man.legs(hull, 0, 0, 1);
    bars.position.set(0, 0.82, 0.42);
    bars.put(new THREE.CylinderGeometry(0.03, 0.03, 0.86, 8), BLACK, (g) => g.rotateZ(Math.PI / 2).translate(0, 0.12, 0)).put(new THREE.CylinderGeometry(0.05, 0.07, 0.24, 8), BLACK);
    jets.push(V(0, 0.04, -1.75), V(-0.42, 0.14, -1.55), V(0.42, 0.14, -1.55));
  } else if (id === 'boat') {
    hull.put(loft([[-2.5, 0.92, -0.25, 0.12, 0.34, 0.36], [-1.2, 1.0, -0.34, 0.14, 0.42, 0.44], [0.5, 0.95, -0.32, 0.2, 0.5, 0.54], [1.8, 0.66, -0.16, 0.34, 0.56, 0.62], [2.7, 0.3, 0.1, 0.48, 0.6, 0.64], [3.25, 0.03, 0.42, 0.56, 0.6, 0.61]]), color)
      .put(loft([[-2.52, 0.7, -0.36, -0.1, 0.0, 0.02], [0.5, 0.74, -0.42, -0.06, 0.06, 0.08], [2.2, 0.36, -0.16, 0.12, 0.2, 0.22], [2.9, 0.05, 0.12, 0.26, 0.3, 0.31]]), 0xeef1f5)
      .put(loft([[-0.1, 0.62, 0.4, 0.5, 0.62, 0.66], [0.55, 0.62, 0.44, 0.6, 0.92, 1.0], [1.3, 0.42, 0.5, 0.6, 0.7, 0.72], [1.9, 0.1, 0.54, 0.6, 0.63, 0.64]]), GLASS)
      .put(box(1.1, 0.12, 1.2), BLACK, (g) => g.translate(0, 0.46, -0.6))
      .put(box(0.7, 0.5, 0.14), accent, (g) => g.rotateX(-0.15).translate(0, 0.72, -0.98))
      .put(loft([[-2.35, 0.5, 0.36, 0.44, 0.6, 0.64], [-1.7, 0.56, 0.36, 0.5, 0.78, 0.86], [-1.15, 0.4, 0.38, 0.5, 0.66, 0.7]]), BLACK)
      .put(box(1.9, 0.06, 0.42), color, (g) => g.rotateX(-0.12).translate(0, 1.24, -2.25))
      .put(loft([[0.6, 0.5, 0.5, 0.55, 0.62, 0.66], [1.8, 0.44, 0.52, 0.58, 0.65, 0.7], [2.7, 0.2, 0.56, 0.6, 0.67, 0.7], [3.2, 0.02, 0.58, 0.6, 0.63, 0.65]]), BLACK);
    for (const s of [-1, 1]) hull.put(box(0.07, 0.8, 0.34), BLACK, (g) => g.rotateX(0.2).translate(s * 0.72, 0.84, -2.15))
      .put(upright(fin([[-2.4, 0.02], [0.9, 0.12], [2.2, 0.34], [0.6, 0.27], [-2.4, 0.2]], 1, 0.05)).rotateZ(s * -0.12).translate(s * 0.985, 0.06, -0.15), 0xffffff)
      .put(box(0.05, 0.07, 3), BLACK, (g) => g.rotateX(-0.045).translate(s * 0.98, 0.34, -0.9))
      .put(new THREE.CylinderGeometry(0.17, 0.2, 0.35, 12), 0x3a404c, (g) => g.rotateX(Math.PI / 2).translate(s * 0.42, 0.06, -2.6));
    seat = V(0, 0.42, -0.62); size = 2.7;
    bars.position.set(0, 0.66, 0.2);
    bars.put(new THREE.TorusGeometry(0.2, 0.03, 6, 16), BLACK, (g) => g.rotateX(-0.5));
    jets.push(V(-0.42, 0.08, -2.75), V(0.42, 0.08, -2.75), V(-0.8, 0.2, -2.55), V(0.8, 0.2, -2.55));
  } else if (id === 'hover') {
    hull.put(loft([[-1.15, 0.26, -0.03, 0.04, 0.08, 0.09], [-0.7, 0.38, -0.06, 0.02, 0.08, 0.1], [0.5, 0.4, -0.06, 0.03, 0.09, 0.11], [1.05, 0.27, 0.02, 0.12, 0.18, 0.2], [1.4, 0.05, 0.2, 0.26, 0.29, 0.3]]), color)
      .put(loft([[-0.95, 0.2, 0.06, 0.09, 0.11, 0.12], [0.6, 0.24, 0.06, 0.1, 0.125, 0.135], [1.0, 0.1, 0.14, 0.18, 0.2, 0.21]]), BLACK)
      .put(box(0.05, 0.3, 0.4), accent, (g) => g.rotateX(0.4).translate(0, 0.2, -1.05));
    for (const s of [-1, 1]) hull.put(new THREE.CylinderGeometry(0.1, 0.12, 0.55, 10), 0x3a404c, (g) => g.rotateX(Math.PI / 2).translate(s * 0.24, -0.02, -0.95))
      .limb(V(s * 0.06, 0.92, -0.02), V(s * 0.12, 0.56, s * 0.3 + 0.12), 0.1, SUIT).limb(V(s * 0.12, 0.56, s * 0.3 + 0.12), V(0, 0.2, s * 0.42), 0.08, SUIT)
      .put(box(0.3, 0.12, 0.17), accent, (g) => g.translate(0.03, 0.17, s * 0.42));
    seat = V(0, 0.9, -0.04); size = 1.6;
    bars.put(box(0.01, 0.01, 0.01), BLACK);
    jets.push(V(-0.24, 0, -1.2), V(0.24, 0, -1.2));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(Math.PI / 2).scale(0.45, 1, 1.35).translate(0, -0.12, 0), new THREE.MeshBasicMaterial({ color: 0x35c9ff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
    body.add(glow);
  } else if (id === 'dolphin') {
    fish(3.7, 0.56, 0.22, mix(0x5f86a8, color, 0.3), 0xe6eef4);
    hull.put(tube([[1.62, 0.12, 0.2, 0.14], [2.0, 0.1, 0.13, 0.08], [2.22, 0.1, 0.05, 0.04]]), mix(0x5f86a8, color, 0.3)).put(upright(fin(DORSAL, 0.75)).translate(0, 0.66, -0.85), mix(0x4a6c8c, color, 0.3));
    ride(0.92, -0.1); size = 2; jets.push(V(0, 0.2, -2));
  } else if (id === 'orca') {
    fish(5, 0.85, 0.3, 0x12161e, 0xf3f6f8);
    hull.put(upright(fin(DORSAL, 1.7, 0.1)).translate(0, 1, -1), 0x12161e).put(tube([[-1.5, 0.98, 0.1, 0.05], [-1, 1.02, 0.42, 0.12], [-0.6, 1.08, 0.1, 0.05]]), 0xb9c4ce);
    for (const s of [-1, 1]) hull.put(ball(0.2, 0, 0, 0).scale(0.4, 0.75, 1.7).translate(s * 0.7, 0.66, 1.5), 0xffffff).put(box(0.04, 0.12, 1.2), color, (g) => g.translate(s * 0.86, 0.35, 0.2));
    ride(1.32, 0.25, 1.4); size = 2.8; jets.push(V(0, 0.3, -2.8)); beat = 4;
  } else if (id === 'shark') {
    const top = mix(0x5b6b7b, color, 0.25);
    fish(4.4, 0.62, 0.3, top, 0xe9edf0, false);
    hull.put(upright(fin(DORSAL, 1.15, 0.08)).translate(0, 0.8, -0.8), top).put(box(0.72, 0.05, 0.32), 0x3a1418, (g) => g.translate(0, 0.02, 1.72));
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) hull.put(box(0.03, 0.34, 0.05), 0x2c3640, (g) => g.rotateX(0.25).translate(s * 0.585, 0.32, 0.85 - i * 0.15));
    for (let i = -3; i <= 3; i++) hull.put(spike(0.05, 0.13, V(0, -1, 0), V(i * 0.09, 0.05, 1.88 - Math.abs(i) * 0.03), 4), 0xffffff);
    ride(1.08, 0.1, 1.1); size = 2.3; jets.push(V(0, 0.3, -2.4)); beat = 7;
  } else if (id === 'whale') {
    const top = mix(0x2f5f8c, color, 0.22);
    fish(7.4, 1.5, 0.3, top, 0xdfe8ec);
    for (let i = -4; i <= 4; i++) hull.put(tube([[0.2, -0.98 + Math.abs(i) * 0.075, 0.03, 0.03], [1.4, -1.0 + Math.abs(i) * 0.075, 0.05, 0.05], [2.7, -0.68 + Math.abs(i) * 0.05, 0.03, 0.03]].map(([z, y, a, c]) => [z, y, a, c]), 5).translate(i * 0.2, 0, 0), 0x9fb3bf);
    hull.put(upright(fin(DORSAL, 0.8, 0.14)).translate(0, 1.4, -1.9), top);
    ride(1.96, 0.5, 1.5); size = 3.9; jets.push(V(0, 0.3, -4.2)); beat = 2.4;
  } else if (id === 'manta') {
    const top = mix(0x22344e, color, 0.35);
    hull.put(tube([[-1.3, 0.3, 0.08, 0.05], [-0.8, 0.32, 0.4, 0.16], [0, 0.34, 0.62, 0.26], [0.75, 0.34, 0.56, 0.2], [1.1, 0.32, 0.4, 0.1]]), top).put(tube([[-1, 0.22, 0.2, 0.05], [0, 0.22, 0.58, 0.2], [1.02, 0.25, 0.38, 0.08]]), 0xeaf0f4);
    for (const s of [-1, 1]) {
      hull.put(upright(fin([[0, 0], [0.62, 0.06], [0.55, 0.16], [0, 0.16]], 1, 0.06)).translate(s * 0.4, 0.26, 1), top).put(ball(0.08, s * 0.55, 0.36, 0.86), 0x0a0d12);
      addWing(s, 0.42, 0.34, 0, 0.34, 0, (p) => p.put(flat(fin([[0, 0.95], [s * 1, 0.5], [s * 2.3, -0.5], [s * 1.2, -0.45], [0, -0.95]], 1, 0.1)), top).put(flat(fin([[s * 0.5, 0.45], [s * 1, 0.3], [s * 1.5, -0.15], [s * 0.9, -0.05]], 1, 0.13)), color));
    }
    tail.position.set(0, 0.3, -1.2); tail.put(tube([[-1.9, 0, 0.012, 0.012], [0, 0, 0.06, 0.05]], 6), top); tailAxis = 'y';
    ride(0.76, -0.1, 1); size = 2; jets.push(V(0, 0.3, -1.4)); beat = 3.2;
  } else if (id === 'ondrak') {
    // Serpent des mers : un cou dressé, des bois de corail, des nageoires en éventail
    const top = mix(0x0f7f86, color, 0.4), belly = 0xf3dfae, coral = 0xff6f5c;
    hull.put(tube([[-1.1, 0.25, 0.42, 0.4], [-0.3, 0.32, 0.56, 0.5], [0.6, 0.42, 0.5, 0.46], [1.2, 0.85, 0.36, 0.4], [1.6, 1.4, 0.27, 0.34], [2.0, 1.72, 0.3, 0.28], [2.5, 1.68, 0.26, 0.2], [2.95, 1.6, 0.13, 0.1]]), top)
      .put(tube([[-0.9, 0.14, 0.36, 0.36], [0.6, 0.3, 0.44, 0.42], [1.25, 0.72, 0.3, 0.38], [1.7, 1.28, 0.2, 0.3], [2.3, 1.58, 0.2, 0.17], [2.88, 1.54, 0.1, 0.08]]), belly);
    for (const s of [-1, 1]) {
      hull.put(ball(0.085, s * 0.24, 1.84, 2.3), 0xffd84a).put(ball(0.04, s * 0.29, 1.86, 2.35), 0x0a0d12)
        .limb(V(s * 0.12, 1.9, 2), V(s * 0.42, 2.45, 1.7), 0.05, coral).limb(V(s * 0.42, 2.45, 1.7), V(s * 0.38, 2.85, 1.75), 0.036, coral).limb(V(s * 0.3, 2.22, 1.82), V(s * 0.62, 2.42, 1.95), 0.034, coral).limb(V(s * 0.42, 2.45, 1.7), V(s * 0.72, 2.7, 1.5), 0.034, coral)
        .put(flat(fin([[0, 0.3], [s * 0.5, 0.35], [s * 0.42, 0.05], [s * 0.6, -0.15], [0, -0.2]], 1, 0.04)).rotateZ(s * 0.5).translate(s * 0.22, 1.7, 1.75), coral);
      addWing(s, 0.42, 0.25, 0.7, 0.3, 0, (p) => p.put(flat(fin([[0, 0.3], [s * 0.9, 0.05], [s * 0.75, -0.2], [s * 0.95, -0.45], [s * 0.55, -0.45], [0, -0.35]], 1, 0.05)), coral));
    }
    for (let i = 0; i < 6; i++) {
      const p = new Part(), k = 1 - i * 0.14;
      p.position.set(0, 0.2, -1 - i * 0.72);
      p.put(tube([[-0.62, 0, 0.36 * k, 0.34 * k], [0, 0, 0.44 * k, 0.42 * k], [0.4, 0, 0.36 * k, 0.34 * k]]), i % 2 ? top : mix(top, 0xffffff, 0.12)).put(upright(fin([[0.25, 0], [-0.1, 0.5], [-0.3, 0]], k)).translate(0, 0.36 * k, 0), coral);
      if (i === 5) p.put(flat(fin(FLUKE, 0.75, 0.06)).translate(0, 0, -0.6), coral);
      chain.push(p); body.add(p);
    }
    ride(0.92, -0.25, 1); size = 3; jets.push(V(0, 0.2, -1.4)); beat = 4;
  } else if (id === 'nacrelin') {
    // Nautile de nacre : coquille en spirale, tentacules et siphon
    const pearl = mix(0xfff1e4, color, 0.12);
    for (let i = 0; i < 20; i++) {
      const a = 0.7 + i * 0.36, d = 1.02 * 0.925 ** i, k = 0.62 * 0.925 ** i;
      hull.put(new THREE.SphereGeometry(k, 12, 9).scale(0.95, 1, 1).translate(0, 0.62 + Math.cos(a) * d * 0.62 - 0.05, Math.sin(a) * d * 0.78 - 0.35), i % 3 === 1 ? color : pearl);
    }
    for (const s of [-1, 1]) hull.put(ball(0.19, s * 0.42, 0.42, 0.85), 0xfdf6e8).put(ball(0.09, s * 0.56, 0.44, 0.94), 0x101622);
    hull.put(tube([[0.3, 0.3, 0.5, 0.42], [0.9, 0.24, 0.42, 0.34], [1.15, 0.22, 0.2, 0.16]]), 0xffb38a);
    tail.position.set(0, 0.2, 1.05);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283, x = Math.cos(a), y = Math.sin(a); tail.limb(V(x * 0.18, y * 0.12, 0), V(x * 0.34, y * 0.26, 0.5), 0.05, 0xffb38a).limb(V(x * 0.34, y * 0.26, 0.5), V(x * 0.24, y * 0.2, 0.95), 0.032, 0xff8f73); }
    ride(1.5, -0.35, 1); size = 1.9; jets.push(V(0, 0.2, -1.4)); beat = 5;
  } else if (id === 'sub') {
    hull.put(tube([[-2.1, 0.4, 0.2, 0.2], [-1.6, 0.4, 0.55, 0.55], [-0.7, 0.4, 0.86, 0.86], [0.7, 0.4, 0.9, 0.9], [1.35, 0.4, 0.74, 0.74]], 20), color)
      .put(new THREE.SphereGeometry(0.78, 20, 14).scale(1, 1, 0.85).translate(0, 0.4, 1.3), GLASS).put(new THREE.TorusGeometry(0.78, 0.09, 8, 24).translate(0, 0.4, 1.34), 0xe9eef2)
      .put(loft([[-0.75, 0.24, 1.1, 1.3, 1.72, 1.74], [0.1, 0.32, 1.1, 1.3, 1.78, 1.8], [0.6, 0.1, 1.1, 1.3, 1.6, 1.62]]), color)
      .limb(V(0, 1.7, -0.2), V(0, 2.35, -0.2), 0.045, 0xe9eef2).limb(V(0, 2.35, -0.2), V(0, 2.35, 0.08), 0.06, 0xe9eef2)
      .put(upright(fin([[0.35, 0], [-0.3, 0.75], [-0.6, 0.75], [-0.5, 0]])).translate(0, 0.7, -1.55), accent);
    for (const s of [-1, 1]) {
      hull.put(flat(fin([[0, 0.3], [s * 0.75, -0.15], [s * 0.75, -0.45], [0, -0.35]], 1, 0.08)).translate(s * 0.4, 0.4, -1.5), accent).put(ball(0.17, s * 0.62, -0.32, 1.2), 0xfff4c0)
        .put(new THREE.CylinderGeometry(0.17, 0.17, 1.7, 10).rotateX(Math.PI / 2).translate(s * 0.72, -0.38, 0.1), 0x3a404c);
      for (let i = 0; i < 3; i++) hull.put(new THREE.TorusGeometry(0.17, 0.045, 6, 16).rotateY(Math.PI / 2).translate(s * 0.88, 0.45, 0.55 - i * 0.55), 0xe9eef2).put(ball(0.14, s * 0.8, 0.45, 0.55 - i * 0.55), 0x9fe6ff);
    }
    spin.position.set(0, 0.4, -2.2);
    for (let i = 0; i < 4; i++) spin.put(box(0.22, 0.62, 0.05).rotateY(0.6).translate(0, 0.34, 0).rotateZ((i * Math.PI) / 2), 0xffc94a);
    size = 2.6; jets.push(V(0, 0.4, -2.3));
  } else if (id === 'sail') {
    const navy = 0x16263f, pale = mix(color, 0xffffff, 0.55), night = mix(color, 0x061226, 0.55);
    for (const x of [-1, 1]) hull.put(loft([[-2.5, 0.2, -0.24, 0.1, 0.34, 0.36], [-1, 0.27, -0.34, 0.1, 0.36, 0.38], [1, 0.26, -0.34, 0.14, 0.4, 0.42], [2.4, 0.14, -0.1, 0.3, 0.48, 0.5], [3.2, 0.02, 0.36, 0.48, 0.54, 0.55]]).translate(x, 0, 0), navy).put(box(0.03, 0.08, 4), color, (g) => g.translate(x * 1.25, 0.24, -0.4));
    hull.put(box(2, 0.1, 2.9), 0x0d1522, (g) => g.translate(0, 0.42, -0.85)).put(box(2.1, 0.13, 0.22), 0xdfe6ee, (g) => g.translate(0, 0.44, 0.7)).put(box(2.1, 0.13, 0.22), 0xdfe6ee, (g) => g.translate(0, 0.44, -2.25))
      .put(loft([[-1.1, 0.34, 0.44, 0.5, 0.62, 0.66], [0, 0.42, 0.44, 0.52, 0.76, 0.84], [0.6, 0.14, 0.44, 0.5, 0.56, 0.58]]), night)
      .limb(V(0, 0.4, 0.75), V(0, 6.6, 0.55), 0.05, 0xdfe6ee).limb(V(-1, 0.45, 2.3), V(1, 0.45, 2.3), 0.045, 0xdfe6ee);
    hull.put(upright(fin([[1.55, 0.1], [0.06, 5], [0.1, 0.2]], 1, 0.02)).translate(0, 0.72, 0.72), color).put(upright(fin([[1.08, 1.68], [0.74, 2.8], [0.09, 2.8], [0.1, 1.68]], 1, 0.03)).translate(0, 0.72, 0.72), pale);
    bars.position.set(0, 1.1, 0.68);
    const edge = [[-2.55, 0.05], [-2.3, 1.1], [-1.85, 2.3], [-1.25, 3.5], [-0.62, 4.6], [-0.08, 5.4]], tone = [night, color, pale, color, night];
    for (let i = 0; i < 5; i++) bars.put(upright(fin([[-0.06, edge[i][1]], [-0.06, edge[i + 1][1]], edge[i + 1], edge[i]], 1, 0.03)), tone[i]);
    bars.limb(V(0, 0, 0), V(0, 0, -2.6), 0.045, 0xdfe6ee);
    seat = V(0, 0.62, -1.45); if (!wild) man.legs(hull, -0.12, -0.9, 0.9); size = 3; jets.push(V(0, 0, -2.4));
  } else if (id === 'car') {
    const dark = mix(color, 0x050a14, 0.6);
    hull.put(loft([[-2.15, 0.86, 0.1, 0.34, 0.6, 0.62], [-1.5, 1.02, -0.02, 0.3, 0.66, 0.7], [-0.6, 0.94, -0.06, 0.2, 0.58, 0.64], [0.4, 0.92, -0.06, 0.18, 0.5, 0.56], [1.35, 1, -0.02, 0.2, 0.5, 0.47], [2, 0.86, 0.06, 0.18, 0.34, 0.32], [2.35, 0.5, 0.1, 0.17, 0.24, 0.25]]), color)
      .put(loft([[-1.9, 0.34, 0.58, 0.62, 0.7, 0.74], [-1.1, 0.6, 0.56, 0.64, 0.92, 0.98], [-0.35, 0.68, 0.52, 0.62, 1.06, 1.13], [0.3, 0.64, 0.5, 0.56, 0.92, 0.98], [1.05, 0.5, 0.46, 0.5, 0.54, 0.56]]), GLASS)
      .put(loft([[-1.2, 0.3, 0.9, 0.96, 1.02, 1.05], [-0.4, 0.42, 1.04, 1.08, 1.14, 1.17], [0.1, 0.34, 0.98, 1.02, 1.08, 1.1]]), color)
      .put(loft([[-2.2, 0.9, -0.08, 0.02, 0.12, 0.13], [1.9, 0.94, -0.1, 0, 0.1, 0.11], [2.42, 0.6, -0.04, 0.04, 0.1, 0.11]]), BLACK)
      .put(box(1.95, 0.05, 0.42), BLACK, (g) => g.rotateX(-0.1).translate(0, 1.06, -2.02)).put(box(1.5, 0.2, 0.1), BLACK, (g) => g.translate(0, 0.36, -2.13)).put(box(0.8, 0.12, 0.2), BLACK, (g) => g.translate(0, 0.16, 2.24));
    for (const s of [-1, 1]) {
      hull.put(box(0.06, 0.42, 0.26), BLACK, (g) => g.translate(s * 0.72, 0.86, -1.95)).put(box(0.44, 0.045, 0.16), 0xe8fbff, (g) => g.rotateZ(s * 0.14).rotateY(s * 0.45).translate(s * 0.62, 0.36, 1.98)).put(box(0.62, 0.05, 0.05), 0xff2a3c, (g) => g.translate(s * 0.48, 0.52, -2.16))
        .put(upright(fin([[-1.05, 0.12], [0.5, 0.16], [0.2, 0.34], [-0.95, 0.5]], 1, 0.05)).translate(s * 0.95, 0, -0.1), dark).put(new THREE.CylinderGeometry(0.1, 0.12, 0.3, 12).rotateX(Math.PI / 2).translate(s * 0.35, 0.18, -2.2), 0x59636f);
      for (const z of [-1.35, 1.35]) {
        hull.put(new THREE.CylinderGeometry(0.43, 0.43, 0.3, 24).rotateZ(Math.PI / 2).translate(s * 0.88, 0.04, z), 0x0c0e12).put(new THREE.CylinderGeometry(0.3, 0.3, 0.31, 20).rotateZ(Math.PI / 2).translate(s * 0.885, 0.04, z), 0x59636f).put(new THREE.CylinderGeometry(0.09, 0.09, 0.33, 12).rotateZ(Math.PI / 2).translate(s * 0.885, 0.04, z), color)
          .put(new THREE.TorusGeometry(0.47, 0.07, 6, 20, Math.PI).rotateY(Math.PI / 2).translate(s * 0.98, 0.06, z), color);
        for (let i = 0; i < 5; i++) hull.put(box(0.32, 0.26, 0.05), 0xb9c4ce, (g) => g.translate(0, 0.15, 0).rotateX((i / 5) * 6.283).translate(s * 0.89, 0.04, z));
      }
    }
    size = 2.4; jets.push(V(-0.35, 0.18, -2.3), V(0.35, 0.18, -2.3));
  } else if (id === 'flyboard' || id === 'jetpack') {
    const board = id === 'flyboard';
    if (board) {
      hull.put(loft([[-0.45, 0.4, -0.08, 0, 0.08, 0.1], [0, 0.6, -0.1, 0, 0.1, 0.12], [0.45, 0.4, -0.08, 0, 0.08, 0.1]]), color);
      const water = new THREE.MeshBasicMaterial({ color: 0xc8f1ff, transparent: true, opacity: 0.5, depthWrite: false });
      for (const s of [-1, 1]) { hull.put(new THREE.CylinderGeometry(0.13, 0.1, 0.3, 10).translate(s * 0.38, -0.2, 0), 0x3a404c); const j = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.34, 2.5, 10, 1, true).translate(s * 0.38, -1.5, 0), water); j.renderOrder = 3; body.add(j); }
    }
    for (const s of [-1, 1]) {
      hull.limb(V(s * 0.12, 0.9, 0), V(s * 0.2, 0.52, 0.12), 0.1, SUIT).limb(V(s * 0.2, 0.52, 0.12), V(s * 0.3, 0.2, board ? 0 : -0.3), 0.08, SUIT).put(box(0.18, 0.14, 0.34), accent, (g) => g.translate(s * 0.3, 0.13, board ? 0.03 : -0.32));
      torso.put(new THREE.CapsuleGeometry(board ? 0.08 : 0.15, board ? 0.2 : 0.5, 4, 10).translate(s * 0.17, 0.36, -0.22), color).put(new THREE.ConeGeometry(0.13, 0.2, 10).translate(s * 0.17, -0.06, -0.22), 0x3a404c);
      if (!board) { torso.put(flat(fin([[0, 0.12], [s * 0.7, -0.2], [s * 0.62, -0.34], [0, -0.16]], 1, 0.04)).translate(s * 0.25, 0.42, -0.24), color); jets.push(V(s * 0.17, 0.78, -0.24)); }
    }
    seat = V(0, 0.9, 0); size = 1.5; if (board) jets.push(V(0, 0, -0.5)); else { down = true; idle = 0.45; }
  } else if (id === 'plane') {
    hull.put(tube([[-2.4, 0.62, 0.1, 0.16], [-1.2, 0.5, 0.36, 0.4], [0, 0.42, 0.5, 0.52], [1.2, 0.4, 0.48, 0.5], [1.75, 0.4, 0.4, 0.4], [1.95, 0.4, 0.12, 0.12]], 16), color)
      .put(box(5.6, 0.1, 0.95), color, (g) => g.translate(0, 0.32, 0.45)).put(box(5.6, 0.11, 0.2), 0xffffff, (g) => g.translate(0, 0.32, 0.1)).put(box(2, 0.07, 0.5), color, (g) => g.translate(0, 0.66, -2.1)).put(upright(fin([[0.3, 0], [-0.15, 0.85], [-0.5, 0.85], [-0.45, 0]])).translate(0, 0.7, -2.05), accent)
      .put(new THREE.PlaneGeometry(0.62, 0.36).rotateX(-0.9).translate(0, 0.98, 0.45), GLASS);
    for (const s of [-1, 1]) hull.put(new THREE.CylinderGeometry(0.2, 0.2, 2.2, 10).rotateX(Math.PI / 2).translate(s * 0.75, -0.42, 0.4), 0xf4f6f8).limb(V(s * 0.75, -0.3, 0.7), V(s * 0.3, 0.1, 0.7), 0.05, 0x3a404c).limb(V(s * 0.75, -0.3, -0.1), V(s * 0.3, 0.1, -0.1), 0.05, 0x3a404c).put(new THREE.CylinderGeometry(0.32, 0.32, 0.02, 18).translate(s * 2, 0.385, 0.5), 0xffffff).put(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 18).translate(s * 2, 0.39, 0.5), accent);
    spin.position.set(0, 0.4, 2.02);
    spin.put(new THREE.ConeGeometry(0.15, 0.32, 12).rotateX(Math.PI / 2).translate(0, 0, 0.1), accent);
    for (let i = 0; i < 3; i++) spin.put(box(0.16, 0.95, 0.04).rotateY(0.4).translate(0, 0.5, 0).rotateZ((i * Math.PI * 2) / 3), BLACK);
    seat = V(0, 0.55, -0.35); size = 2.9; jets.push(V(0, 0.55, -2.5));
  } else if (id === 'rocket') {
    hull.put(tube([[-1.9, 0.4, 0.34, 0.34], [-1.5, 0.4, 0.5, 0.5], [0.6, 0.4, 0.5, 0.5], [1.5, 0.4, 0.34, 0.34]], 18), 0xf4f6f8).put(tube([[1.45, 0.4, 0.36, 0.36], [2, 0.4, 0.2, 0.2], [2.4, 0.4, 0.02, 0.02]], 18), color).put(new THREE.CylinderGeometry(0.515, 0.515, 0.24, 18).rotateX(Math.PI / 2).translate(0, 0.4, 0.75), color)
      .put(new THREE.CylinderGeometry(0.36, 0.26, 0.35, 16).rotateX(Math.PI / 2).translate(0, 0.4, -2), 0x3a404c);
    for (let i = 0; i < 4; i++) hull.put(upright(fin([[0.6, 0.4], [-0.35, 1.1], [-0.75, 1.1], [-0.4, 0.4]], 1, 0.09)).rotateZ(Math.PI / 4 + (i * Math.PI) / 2).translate(0, 0.4, -1.35), color);
    for (const s of [-1, 1]) hull.put(new THREE.TorusGeometry(0.17, 0.045, 6, 16).rotateY(Math.PI / 2).translate(s * 0.49, 0.5, 1), 0x3a404c).put(ball(0.14, s * 0.4, 0.5, 1), 0x7fe0ff);
    ride(1.02, -0.25, 1.1); size = 2.4; idle = 0.55; jets.push(V(0, 0.4, -2.1));
  } else if (id === 'bird') {
    const red = mix(0xe5262b, color, 0.4);
    hull.put(tube([[-1.2, 0.42, 0.16, 0.12], [-0.7, 0.4, 0.42, 0.36], [0.2, 0.4, 0.54, 0.5], [0.9, 0.62, 0.38, 0.38], [1.25, 0.86, 0.33, 0.35], [1.55, 0.88, 0.2, 0.22]]), red)
      .put(tube([[1.42, 0.88, 0.17, 0.2], [1.75, 0.82, 0.12, 0.15], [1.95, 0.62, 0.03, 0.04]]), 0x1a1a1e);
    for (const s of [-1, 1]) {
      hull.put(ball(0.17, 0, 0, 0).scale(0.4, 1, 1).translate(s * 0.27, 0.95, 1.36), 0xffffff).put(ball(0.05, s * 0.34, 0.97, 1.4), 0x0a0d12);
      addWing(s, 0.4, 0.55, 0.25, 0.55, 0, (p) => p.put(flat(fin([[0, 0.5], [s * 1.2, 0.55], [s * 1.5, 0.25], [0, 0.05]], 1, 0.08)), red).put(flat(fin([[0, 0.1], [s * 1.5, 0.3], [s * 1.9, 0], [0, -0.3]], 1, 0.07)), 0xffc61a).put(flat(fin([[0, -0.2], [s * 1.8, 0.05], [s * 2.5, -0.35], [s * 1.9, -0.45], [s * 1.7, -0.7], [s * 1.2, -0.6], [s * 0.9, -0.85], [s * 0.5, -0.65], [0, -0.7]], 1, 0.06)), 0x1668d8));
    }
    tail.position.set(0, 0.42, -1.1);
    [-0.2, 0, 0.2].forEach((x, i) => tail.put(flat(fin([[-0.09, 0], [0.09, 0], [0.06, -1.6 - (i % 2) * 0.5], [-0.06, -1.6 - (i % 2) * 0.5]], 1, 0.05)).rotateY(-x).translate(x * 0.4, 0, 0), [0x1668d8, red, 0x1668d8][i]));
    ride(1, -0.1, 1); size = 2.1; beat = 7; jets.push(V(0, 0.4, -1.5));
  } else {
    // Obsidrak : quatre ailes, corps d'obsidienne et cristaux
    const stone = mix(0x1d1a2b, color, 0.12), crystal = mix(0x59f0ff, color, 0.25), membrane = mix(0x6a4bd8, color, 0.35);
    hull.put(tube([[-1.4, 0.4, 0.3, 0.3], [-0.6, 0.45, 0.6, 0.55], [0.5, 0.5, 0.62, 0.6], [1.2, 0.85, 0.36, 0.42], [1.8, 1.3, 0.24, 0.3]], 7), stone)
      .put(tube([[1.7, 1.32, 0.24, 0.26], [2.05, 1.46, 0.3, 0.27], [2.5, 1.36, 0.2, 0.17], [2.95, 1.24, 0.1, 0.07]], 7), stone).put(tube([[2.1, 1.2, 0.17, 0.07], [2.8, 1.1, 0.08, 0.04]], 6), 0x37324d);
    for (let i = 0; i < 5; i++) if (i !== 2 && i !== 1 || wild) hull.put(spike(0.1, 0.5 - Math.abs(i - 2) * 0.05, V(0, 1, -0.5), V(0, [0.7, 0.9, 1.02, 1.12, 1.55][i], [-1.15, -0.6, 0, 0.95, 1.55][i]), 5), crystal);
    for (const s of [-1, 1]) {
      hull.put(ball(0.07, s * 0.22, 1.52, 2.35), crystal).put(spike(0.075, 0.75, V(s * 0.45, 0.6, -1), V(s * 0.16, 1.62, 1.95), 5), crystal).put(spike(0.05, 0.4, V(s, 0.1, -0.7), V(s * 0.24, 1.35, 2), 5), crystal)
        .limb(V(s * 0.4, 0.15, 0.6), V(s * 0.5, -0.25, 0.3), 0.12, stone).limb(V(s * 0.4, 0.15, -0.6), V(s * 0.5, -0.3, -1), 0.15, stone);
      for (let i = 0; i < 3; i++) hull.put(spike(0.035, 0.16, V(0, -0.4, 1), V(s * 0.5 + (i - 1) * 0.08, -0.28, 0.32), 4), crystal);
      for (const [z, k, phase] of [[0.55, 1, 0], [-0.5, 0.68, 0.9]]) addWing(s, 0.42, 0.75, z, 0.48, phase, (p) => p
        .put(flat(fin([[0, 0.25], [s * 1.2, 0.55], [s * 2.7, -0.2], [s * 2, -0.35], [s * 1.75, -0.95], [s * 1.15, -0.6], [s * 0.75, -1.05], [0, -0.45]], k, 0.05)), membrane)
        .limb(V(0, 0.03, 0.2 * k), V(s * 1.2 * k, 0.05, 0.52 * k), 0.07 * k, stone).limb(V(s * 1.2 * k, 0.05, 0.52 * k), V(s * 2.65 * k, 0.03, -0.2 * k), 0.045 * k, stone).put(spike(0.06, 0.35 * k, V(0, 0.2, 1), V(s * 1.2 * k, 0.05, 0.55 * k), 5), crystal));
    }
    tail.position.set(0, 0.4, -1.3); tailAxis = 'y';
    tail.put(tube([[-2.3, 0.05, 0.05, 0.05], [-1.2, -0.05, 0.16, 0.16], [0, 0, 0.3, 0.3]], 7), stone);
    for (const a of [-0.5, 0, 0.5]) tail.put(spike(0.09, 0.55, V(a, 0.15, -1), V(0, 0.05, -2.2), 5), crystal);
    ride(1.12, -0.1, 1.15); size = 2.9; beat = 4.5; jets.push(V(0, 0.4, -1.8));
  }
  torso.position.copy(seat);
  const hasRider = !wild && id !== 'sub' && id !== 'car';
  torso.visible = hasRider;
  if (hasRider) { torso.bake(shadow); man.head.bake(shadow); }
  // Jetpack d'appoint, visible pendant le bonus
  const pack = new Part();
  if (!wild) for (const s of [-1, 1]) pack.put(new THREE.CapsuleGeometry(0.17, 0.7, 4, 10).translate(s * 0.62, 0.55, 0), 0xff3a2a).put(new THREE.ConeGeometry(0.17, 0.26, 10).translate(s * 0.62, 0, 0), 0x3a404c).put(new THREE.CylinderGeometry(0.175, 0.175, 0.12, 10).translate(s * 0.62, 0.7, 0), 0xffffff);
  pack.position.set(0, seat.y - 0.35, seat.z - 0.2); pack.visible = false; body.add(pack);
  for (const p of [hull, bars, tail, spin, pack, ...chain, ...wings.map((w) => w.part)]) p.bake(shadow);

  const flames = new THREE.Group(), cone = new THREE.ConeGeometry(0.2, 2.4, 12, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -1.2);
  for (const j of jets) { const f = new THREE.Mesh(cone, jets.length > 1 && Math.abs(j.x) === Math.max(...jets.map((o) => Math.abs(o.x))) && jets.length > 2 ? VIOLET : BLUE); f.position.copy(j); if (down) f.rotation.x = -Math.PI / 2; f.renderOrder = 3; flames.add(f); }
  if (!wild) for (const s of [-1, 1]) { const f = new THREE.Mesh(cone, BLUE); f.position.set(s * 0.62, -0.05, 0); f.rotation.x = -Math.PI / 2; f.renderOrder = 3; pack.add(f); }
  const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16).scale(1.35, 1.3, size * 1.12).translate(0, 0.65, 0), shieldMat);
  shield.renderOrder = 4; shield.visible = false;
  body.add(flames); root.add(shield);

  let air = 0, glow = 0;
  const standing = STANDING.includes(id);
  return {
    root, size,
    update(k, dt, t) {
      root.position.set(k.x, k.y + 0.12, k.z);
      root.rotation.set(k.pitch, k.heading, k.roll);
      const e = k.trick ? k.trickT * k.trickT * (3 - 2 * k.trickT) * Math.PI * 2 : 0;
      pivot.rotation.set(k.trick === 1 ? -e : 0, k.trick === 2 ? e * k.trickDir : 0, 0);
      air += ((k.airborne ? 1 : 0) - air) * (1 - Math.exp(-dt * 6));
      glow += ((k.boost > 0 || k.turboOn ? 1 : idle) - glow) * (1 - Math.exp(-dt * 10));
      const swim = t * (beat * (0.7 + Math.min(k.speed, 45) * 0.022)), wave = Math.sin(swim);
      tail.rotation[tailAxis] = wave * (id === 'nacrelin' ? 0.12 : 0.32) + (tailAxis === 'y' ? k.steer * 0.3 : 0);
      for (const w of wings) w.part.rotation.z = w.side * (Math.sin(swim + w.phase) * w.amp + w.amp * 0.25);
      chain.forEach((p, i) => { const q = swim * 1.3 - i * 0.85; p.position.y = 0.2 + Math.sin(q) * 0.09 * (i + 1); p.position.x = k.steer * 0.05 * (i + 1) ** 1.5; p.rotation.x = Math.cos(q) * 0.13 * Math.min(i + 1, 4); });
      spin.rotation.z = t * 32;
      pack.visible = k.fly > 0;
      if (id === 'sail') bars.rotation.y = 0.35 + k.steer * 0.35 + Math.sin(t * 3) * 0.03; else if (id === 'jetski') bars.rotation.y = -k.steer * 0.4; else bars.rotation.z = k.steer * 0.8;
      torso.rotation.set((standing ? 0.12 : -0.04) - air * 0.1 + glow * 0.12, 0, k.steer * 0.2);
      torso.position.y = seat.y + (standing ? 0 : air * 0.07);
      man.head.rotation.set(-0.1, -k.steer * 0.35, -k.steer * 0.18);
      flames.visible = glow > 0.02;
      for (const f of flames.children) f.scale.set(glow, glow, glow * (down ? 1 : 1.9) * (0.88 + 0.16 * Math.sin(t * 60 + f.position.x * 9)));
      const hot = k.rage > 0; shield.material = hot ? rageMat : shieldMat;
      shield.visible = hot ? k.rage > 1.2 || Math.sin(t * 25) > 0 : k.shield > 0 && (k.shield > 1.5 || Math.sin(t * 25) > 0);
    },
    dispose() { root.removeFromParent(); root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); },
  };
}
