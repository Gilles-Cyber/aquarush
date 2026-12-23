// Ce qui vit et bouge dans le décor : poissons, baleines, oiseaux, nuages, pluie, feux d'artifice.
import { isTouch } from './input.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapDef, Mode } from './maps.ts';
import { createVehicleModel, type VehicleModel } from './models.ts';
import { Ski } from './physics.ts';
import { SKYWAY, clearOf, join, many } from './places.ts';
import type { Race } from './race.ts';
import { sway } from './seabed.ts';
import { groundHeight } from './terrain.ts';
import { TRACK_LENGTH, at, headingOf, zoneWeights } from './track.ts';
import type { VehicleId } from './vehicles.ts';
import { sampleWaves } from './waves.ts';
import { CLOCK } from './world.ts';

interface Mover { mesh: THREE.InstancedMesh; tick: (o: THREE.Object3D, i: number, t: number) => void }
interface Beast { k: Ski; m: VehicleModel; tick: (k: Ski, t: number) => void }
const R = Math.random, TAU = Math.PI * 2;
/** Battement des nageoires : tout ce qui dépasse `from` sur les côtés monte et descend. */
function flap<T extends THREE.Material>(m: T, from: number, force: number, speed: number): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlap = CLOCK;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFlap;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { float q = float(gl_InstanceID)*2.1; transformed.y += sin(uFlap*${speed.toFixed(1)}+q)*max(abs(position.x)-${from.toFixed(2)},0.)*${force.toFixed(2)}; }`);
  };
  m.customProgramCacheKey = () => `flap${from}_${force}_${speed}`;
  return m;
}
/** Frétillement de la queue, calculé par la carte graphique. */
function wriggle<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlap = CLOCK;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFlap;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += sin(uFlap*11.+float(gl_InstanceID)*1.9-position.z*2.6)*.16*(.45-position.z);');
  };
  m.customProgramCacheKey = () => 'wriggle';
  return m;
}
const lambert = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

export class Life {
  readonly group = new THREE.Group();
  private movers: Mover[] = [];
  private beasts: Beast[] = [];
  private follow: THREE.Object3D[] = [];
  private rain: THREE.LineSegments | null = null;
  private o = new THREE.Object3D();
  /** Éclair en cours, de 0 à 1. */
  flash = 0;
  private nextFlash = 5;
  private storm: boolean;
  private dark = { value: 0 };
  private who = { x: 0, y: 0, z: 0 };
  private prey: THREE.InstancedMesh | null = null;
  private snow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private hunter: Beast | null = null;
  private balls: { mesh: THREE.InstancedMesh; w: number; y: number }[] = [];
  private spins: { o: THREE.Object3D; axis: 'x' | 'y'; w: number }[] = [];
  private works: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(map: MapDef, mode: Mode) {
    this.storm = map.kind === 'storm' && mode !== 'deep';
    this.works = this.fireworks();
    if (mode === 'deep') { this.reef(); this.abyss(); this.plankton(); return; }
    this.birds(mode === 'air' ? 46 : 26, this.storm ? 0xaab6c0 : 0xf6f8fa);
    if (mode === 'sea') for (let i = 0; i < 3; i++) this.leaper(i);
    if (mode === 'air') { this.clouds(map); this.beast('manta', 0x35c9ff, 60, 14, 0.05); }
    if (map.kind === 'tropic' || map.kind === 'port') { this.helicopter(); this.balloons(map.kind === 'tropic' ? 5 : 3); }
    if (mode === 'sea' && map.kind !== 'storm') this.boats(map.kind === 'future' ? 2 : 4);
    if (map.kind === 'future') this.traffic(map);
    if (this.storm) this.rainfall();
  }

  private instanced(g: THREE.BufferGeometry, m: THREE.Material, n: number, tick: Mover['tick'], color?: (i: number) => THREE.Color) {
    const mesh = new THREE.InstancedMesh(g, m, n);
    mesh.frustumCulled = false;
    if (color) for (let i = 0; i < n; i++) mesh.setColorAt(i, color(i));
    this.movers.push({ mesh, tick }); this.group.add(mesh);
  }
  private wild(id: VehicleId, color: number, tick: Beast['tick']) {
    const m = createVehicleModel(id, color, color, false, true), k = new Ski();
    k.vz = 9; this.group.add(m.root); this.beasts.push({ k, m, tick });
  }
  /** Grand animal qui suit le circuit à distance, à contre-rythme de la course. */
  private beast(id: VehicleId, color: number, lat: number, dy: number, speed: number, scale = 1) {
    const s0 = R() * TRACK_LENGTH;
    this.wild(id, color, (k, t) => {
      const s = s0 + t * speed * 100, p = at(s, lat), q = at(s + 6, lat), j = Math.hypot(p.x - k.x, p.z - k.z) > 30 ? 1 : 0.05;
      k.x += (p.x - k.x) * j; k.z += (p.z - k.z) * j;
      k.y = Math.max(p.y + dy + Math.sin(t * 0.3 + lat) * 3, groundHeight(k.x, k.z) + 3);
      const h = headingOf(q); k.heading += Math.atan2(Math.sin(h - k.heading), Math.cos(h - k.heading)) * 0.04;
    });
    this.beasts[this.beasts.length - 1].m.root.scale.setScalar(scale);
  }

  private reef() {
    const eyes = (x: number, y: number, z: number, e = 0.06) => [-1, 1].map((k): [THREE.BufferGeometry, number] => [new THREE.SphereGeometry(e, 5, 3).translate(k * x, y, z), 0x101010]);
    // Poisson-ange rayé, à longues nageoires
    const angel = join([[new THREE.SphereGeometry(1, 8, 6).scale(0.13, 0.5, 0.58), 0xffffff], [new THREE.SphereGeometry(1, 8, 6).scale(0.14, 0.51, 0.1).translate(0, 0, 0.2), 0x20242c], [new THREE.SphereGeometry(1, 8, 6).scale(0.14, 0.46, 0.08).translate(0, 0, -0.14), 0x20242c],
      [new THREE.ConeGeometry(0.32, 0.5, 4).scale(0.15, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -0.68), 0xffe9b0], [new THREE.ConeGeometry(0.2, 0.85, 4).scale(0.15, 1, 1).rotateX(-0.7).translate(0, 0.62, -0.3), 0xffffff], [new THREE.ConeGeometry(0.2, 0.75, 4).scale(0.15, 1, 1).rotateX(Math.PI + 0.7).translate(0, -0.6, -0.3), 0xffffff], ...eyes(0.1, 0.1, 0.42)]);
    // Poisson fuselé, dos sombre et ventre clair
    const slim = join([[new THREE.SphereGeometry(1, 7, 5).scale(0.14, 0.2, 0.75), 0xffffff], [new THREE.SphereGeometry(1, 7, 3, 0, TAU, 0, 1.2).scale(0.145, 0.21, 0.74).translate(0, 0.01, 0), 0x8fa3b8], [new THREE.ConeGeometry(0.26, 0.4, 4).scale(0.15, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -0.88), 0xdfe8f0], [new THREE.ConeGeometry(0.12, 0.3, 4).scale(0.2, 1, 1).rotateX(-0.6).translate(0, 0.24, -0.05), 0x8fa3b8], ...eyes(0.11, 0.05, 0.5, 0.05)]);
    const palette = [0xff8a1e, 0xffd23c, 0x35c9ff, 0xff5f9b, 0x7dff9a, 0xb28bff].map((c) => new THREE.Color(c));
    // Bancs qui s'ouvrent au passage du joueur
    const swarm = (g: THREE.BufferGeometry, n: number, per: number, zone: number[], size: number, color: (i: number) => THREE.Color) => {
      if (isTouch) n = Math.ceil(n / 2); // les téléphones dessinent moitié moins de bancs
      const spots: { x: number; y: number; z: number; r: number; w: number }[] = [];
      while (spots.length < n) { const f = R(), k = zoneWeights(f); if (Math.max(...zone.map((z) => k[z])) < R()) continue; const p = at(f * TRACK_LENGTH, (R() < 0.5 ? 1 : -1) * (6 + R() * 15)); spots.push({ x: p.x, y: p.y + (R() - 0.4) * 7, z: p.z, r: 4 + R() * 6, w: (0.25 + R() * 0.3) * (R() < 0.5 ? 1 : -1) }); }
      const q = Array.from({ length: n * per }, () => [R(), R(), R(), 0]), floor = spots.map((c) => groundHeight(c.x, c.z) + 1.2);
      this.instanced(g, wriggle(lambert()), q.length, (o, i, t) => {
        const c = spots[i % n], [a, b, d] = q[i], w = t * c.w + a * 1.7, r = c.r + (b - 0.5) * 4;
        let x = c.x + Math.cos(w) * r, y = Math.max(c.y + (d - 0.5) * 4 + Math.sin(t * 0.7 + a * 9) * 0.5, floor[i % n]), z = c.z + Math.sin(w) * r;
        const dx = x - this.who.x, dy = y - this.who.y, dz = z - this.who.z, l = Math.hypot(dx, dy, dz), goal = l < 9 ? 1 - l / 9 : 0;
        const e = (q[i][3] += (goal - q[i][3]) * (goal > q[i][3] ? 0.3 : 0.03)), k = (e * 6) / (l || 1);
        x += dx * k; y += dy * k * 0.7; z += dz * k;
        o.position.set(x, y, z); o.rotation.set(0, e > 0.15 ? Math.atan2(dx, dz) : Math.atan2(-Math.sin(w) * c.w, Math.cos(w) * c.w), 0); o.scale.setScalar(size * (0.75 + d * 0.6));
      }, color);
    };
    swarm(angel, 12, 13, [0], 1, (i) => palette[(i % 12) % palette.length]);
    swarm(slim, 9, 16, [1, 2], 0.95, (i) => palette[((i % 9) * 5 + 2) % palette.length]);

    // Grands tourbillons de sardines : chaque couche tourne d'un bloc, la carte graphique fait frétiller les queues
    for (const [f, lat, up] of [[0.12, 24, 5], [0.36, -25, 6], [0.44, 26, 4], [0.6, -30, 9], [0.985, -26, 5]]) {
      const c = at(f * TRACK_LENGTH, lat);
      for (let k = 0; k < 3; k++) {
        const r = 4 + k * 2.6, list = Array.from({ length: 80 + k * 40 }, () => { const a = R() * TAU, h = (R() - 0.5) * 11, q = r * Math.sqrt(1 - (h / 7) ** 2) + (R() - 0.5) * 1.6; return { x: Math.cos(a) * q, y: h, z: Math.sin(a) * q, a: Math.atan2(Math.sin(a), -Math.cos(a)) + Math.PI, s: [0.8, 0.8, 0.8] as [number, number, number] }; });
        const mesh = many(slim, wriggle(new THREE.MeshPhongMaterial({ vertexColors: true, color: 0xbfd8ea, shininess: 60, specular: 0x9fc4dd })), list);
        mesh.position.set(c.x, Math.max(c.y + up, groundHeight(c.x, c.z) + 8), c.z); this.balls.push({ mesh, w: 0.75 - k * 0.14, y: mesh.position.y }); this.group.add(mesh);
      }
    }

    // Tortues
    const shell = join([[new THREE.SphereGeometry(1, 14, 7, 0, TAU, 0, 1.6).scale(0.8, 0.42, 1), 0x5d6b33], [new THREE.SphereGeometry(1, 14, 5, 0, TAU, 0, 1.6).scale(0.78, -0.2, 0.97), 0xe2d39a], [new THREE.SphereGeometry(0.27, 9, 7).scale(0.9, 0.85, 1.2).translate(0, 0.05, 1.2), 0x7a9150], ...eyes(0.2, 0.12, 1.35, 0.05),
      ...[[1, 0.55, 1.5, 0.42], [-1, 0.55, 1.5, 0.42], [1, -0.75, 0.75, 0.3], [-1, -0.75, 0.75, 0.3]].map(([s, z, l, w]): [THREE.BufferGeometry, number] => [new THREE.SphereGeometry(1, 9, 5).scale(l / 2, 0.06, w).rotateY(s * 0.5).translate(s * (0.62 + l / 2), 0, z), 0x7a9150])]);
    const roam = (n: number, lat: [number, number], up: [number, number], speed: number) => Array.from({ length: n }, (_, i) => ({ s: (i / n) * TRACK_LENGTH + R() * 40, lat: (i % 2 ? 1 : -1) * (lat[0] + R() * lat[1]), up: up[0] + R() * up[1], v: speed * (0.7 + R() * 0.6), k: R() * 9 }));
    const drift = (list: ReturnType<typeof roam>, size: number) => (o: THREE.Object3D, i: number, t: number) => {
      const q = list[i], s = q.s + t * q.v, f = (s / 3) % 1, a = at(s - 1.5, q.lat), b = at(s + 1.5, q.lat), y = Math.max(a.y + (b.y - a.y) * f + q.up + Math.sin(t * 0.3 + q.k) * 1.5, groundHeight(a.x, a.z) + 1.5);
      o.position.set(a.x + (b.x - a.x) * f, y, a.z + (b.z - a.z) * f); o.rotation.set(Math.sin(t * 0.3 + q.k) * 0.15, headingOf(a), Math.sin(t * 0.5 + q.k) * 0.12); o.scale.setScalar(size * (0.85 + (q.k % 1) * 0.4));
    };
    this.instanced(shell, flap(lambert(), 0.7, 0.55, 2), 11, drift(roam(11, [8, 14], [-1, 6], 2.2), 1.15));
    // Raies pastenagues au ras du fond
    const ray = join([[new THREE.SphereGeometry(1, 16, 7).scale(1.5, 0.16, 0.95), 0x8c7a5c], [new THREE.CylinderGeometry(0.05, 0.015, 2.2, 5).rotateX(Math.PI / 2).translate(0, 0.05, -1.9), 0x6f5f46], [new THREE.SphereGeometry(0.1, 6, 5).translate(0.25, 0.15, 0.6), 0x15120e], [new THREE.SphereGeometry(0.1, 6, 5).translate(-0.25, 0.15, 0.6), 0x15120e]]);
    this.instanced(ray, flap(lambert(), 0.4, 0.5, 2.6), 12, drift(roam(12, [4, 20], [-40, 0], 2.6), 1.1));

    // Méduses, lumineuses dans la pénombre
    const bell = new THREE.SphereGeometry(1, 16, 8, 0, TAU, 0, Math.PI / 2), arms = Array.from({ length: 9 }, (_, i) => new THREE.CylinderGeometry(0.035, 0.008, 3.2, 4).translate(Math.cos(i * 0.7) * 0.55, -1.5, Math.sin(i * 0.7) * 0.55));
    const jelly = mergeGeometries([bell, ...arms])!, js: { x: number; y: number; z: number; k: number }[] = [];
    while (js.length < 44) { const f = R(), k = zoneWeights(f); if (R() > 0.15 + k[3] + k[2] * 0.7) continue; const p = at(f * TRACK_LENGTH, (R() - 0.5) * 62); js.push({ x: p.x, y: p.y + 1 + R() * 10, z: p.z, k: R() * 9 }); }
    const tints = [0xff9ff0, 0x7fe8ff, 0xb79bff, 0xffc49b].map((c) => new THREE.Color(c));
    this.instanced(jelly, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), js.length, (o, i, t) => {
      const p = js[i], q = Math.sin(t * 1.6 + p.k);
      o.position.set(p.x, Math.min(p.y + Math.sin(t * 0.4 + p.k) * 1.5, -3), p.z); o.rotation.set(0, p.k, q * 0.1); o.scale.set(1.2 + q * 0.16, 1.2 - q * 0.2, 1.2 + q * 0.16);
    }, (i) => tints[i % 4]);

    // Géants
    this.beast('whale', 0x3f7fb0, 34, 4, 0.05, 2.4); this.beast('whale', 0x5a6f95, -38, 7, 0.04, 1.9); this.beast('whale', 0x2f5f8c, 27, 13, 0.06, 1.5);
    this.beast('manta', 0x35c9ff, -20, 4, 0.07, 1.6); this.beast('manta', 0x8b6bff, 24, 6, 0.06, 1.4); this.beast('manta', 0x35c9ff, -15, 9, 0.055, 1.2);
    this.beast('shark', 0x6a7a8a, -28, 0, 0.09, 1.3); this.beast('shark', 0x59697a, 31, 2, 0.08, 1.5);
    this.beast('dolphin', 0x6fa3c8, 17, 5, 0.12); this.beast('dolphin', 0x7fb0d0, 20, 6.5, 0.12, 0.85); this.beast('orca', 0xffffff, 44, 6, 0.08, 1.3);

    // Rayons de lumière qui descendent de la surface
    const beams = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { uDark: this.dark, uT: CLOCK },
      vertexShader: 'varying float vY, vD, vA; void main(){ vY = uv.y; vA = uv.x; vec4 m = modelViewMatrix*vec4(position,1.); vD = -m.z; gl_Position = projectionMatrix*m; }',
      fragmentShader: 'varying float vY, vD, vA; uniform float uDark, uT; void main(){ float s = .6+.4*sin(vA*31.+uT*.9)*sin(vA*13.-uT*.6); gl_FragColor = vec4(vec3(.5,.88,.95)*vY*vY*.2*s*(1.-uDark)*smoothstep(4.,22.,vD)*(1.-smoothstep(60.,120.,vD)),1.); }',
    });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2 + R() * 1.5, 4 + R() * 4, 38, 12, 1, true).translate(0, -19, 0), beams), a = (i / 12) * TAU, r = 18 + R() * 42;
      m.userData.off = [Math.cos(a) * r, Math.sin(a) * r]; m.rotation.z = 0.24; m.renderOrder = 3; m.frustumCulled = false; this.follow.push(m); this.group.add(m);
    }

    // Poissons dorés à croquer
    const gold = join([[new THREE.SphereGeometry(1, 10, 8).scale(0.24, 0.42, 0.72), 0xffc31f], [new THREE.SphereGeometry(1, 10, 6, 0, TAU, 1.7, 1.4).scale(0.25, 0.43, 0.7), 0xffeb9a], [new THREE.ConeGeometry(0.42, 0.6, 4).scale(0.18, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -0.9), 0xff8a1e], [new THREE.ConeGeometry(0.2, 0.5, 4).scale(0.2, 1, 1).rotateX(-0.6).translate(0, 0.52, -0.1), 0xff8a1e], ...eyes(0.17, 0.1, 0.46, 0.09)]);
    this.prey = new THREE.InstancedMesh(gold, wriggle(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x8a5200 })), 400); this.prey.count = 0; this.prey.frustumCulled = false; this.group.add(this.prey);
  }

  /** Abysses : poissons-lanternes, gardien tentaculaire, requin géant. */
  private abyss() {
    const teeth = Array.from({ length: 9 }, (_, i): [THREE.BufferGeometry, number] => { const a = -0.9 + i * 0.225; return [new THREE.ConeGeometry(0.05, 0.3, 4).rotateX(i % 2 ? 0 : Math.PI).translate(Math.sin(a) * 0.62, i % 2 ? -0.24 : 0.12, 0.35 + Math.cos(a) * 0.48), 0xf4f0dc]; });
    const angler = join([[new THREE.SphereGeometry(0.85, 14, 10).scale(0.85, 0.9, 1.1), 0x3b2f3f], [new THREE.SphereGeometry(0.62, 12, 6).scale(1, 0.3, 0.75).translate(0, -0.06, 0.45), 0x5a1420], ...teeth, [new THREE.ConeGeometry(0.55, 0.8, 5).scale(0.2, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -1.2), 0x2b2230], [new THREE.CylinderGeometry(0.03, 0.05, 1.5, 5).rotateX(0.75).translate(0, 1.15, 0.7), 0x3b2f3f],
      [new THREE.SphereGeometry(0.13, 7, 6).translate(0.42, 0.42, 0.62), 0xdff6ff], [new THREE.SphereGeometry(0.13, 7, 6).translate(-0.42, 0.42, 0.62), 0xdff6ff]]);
    const spots = Array.from({ length: 13 }, (_, i) => { const p = at((0.74 + (i / 13) * 0.17) * TRACK_LENGTH, (i % 2 ? 1 : -1) * (9 + R() * 17)); return { x: p.x, y: p.y - 3 + R() * 9, z: p.z, k: R() * 9 }; });
    const place = (o: THREE.Object3D, i: number, t: number) => { const p = spots[i]; o.position.set(p.x + Math.sin(t * 0.25 + p.k) * 5, Math.max(p.y + Math.sin(t * 0.5 + p.k), groundHeight(p.x, p.z) + 2), p.z + Math.cos(t * 0.2 + p.k) * 5); o.rotation.set(0, Math.atan2(this.who.x - o.position.x, this.who.z - o.position.z), 0); o.scale.setScalar(1.2 + (p.k % 1)); };
    this.instanced(angler, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x141018, side: THREE.DoubleSide }), spots.length, place);
    this.instanced(new THREE.SphereGeometry(0.24, 10, 8).translate(0, 1.72, 1.25), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.4, 2) }), spots.length, place);
    this.instanced(new THREE.SphereGeometry(0.95, 14, 10).translate(0, 1.72, 1.25), new THREE.MeshBasicMaterial({ color: 0x1c8f86, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }), spots.length, place);

    // Le gardien : une masse dans la roche, deux yeux, des tentacules qui balaient le canyon
    for (const [f, side] of [[0.79, 1], [0.86, -1]]) {
      const c = at(f * TRACK_LENGTH, side * 34), y = groundHeight(c.x, c.z), g = new THREE.Group();
      const arm = new THREE.CylinderGeometry(0.12, 1.5, 24, 10, 26, true).translate(0, 12, 0), p = arm.attributes.position;
      for (let i = 0; i < p.count; i++) { const h = p.getY(i) / 24; p.setZ(i, p.getZ(i) + h * h * 9); }
      arm.computeVertexNormals();
      const suckers = Array.from({ length: 15 }, (_, i) => { const h = 0.12 + i * 0.055; return new THREE.SphereGeometry(0.42 * (1.1 - h), 6, 5).translate(0, h * 24, h * h * 9 + 1.35 * (1 - h) + 0.12); });
      const limb = join([[arm, 0x5b2348], ...suckers.map((s): [THREE.BufferGeometry, number] => [s, 0xe59ac0])]);
      g.add(many(limb, sway(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1c0716, side: THREE.DoubleSide }), 24, 5.5), Array.from({ length: 7 }, (_, i) => { const a = -1.5 + i * 0.5, s = 0.75 + (i % 3) * 0.18; return { x: Math.sin(a) * 9, y: -1, z: Math.cos(a) * 6, a: a * 0.8, s: [s, s, s] as [number, number, number] }; })));
      const head = join([[new THREE.SphereGeometry(8, 22, 14).scale(1, 0.85, 0.9).translate(0, 5, -5), 0x4a1c3c]]);
      g.add(new THREE.Mesh(head, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x16060f })));
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 12).scale(1, 0.75, 0.6).translate(s * 3.4, 6.4, 1.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.3, 0.2) })), u = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8).scale(0.45, 1.5, 0.5).translate(s * 3.4, 6.4, 1.85), new THREE.MeshBasicMaterial({ color: 0x050208 })); g.add(e, u); }
      g.position.set(c.x, y, c.z); g.rotation.y = headingOf(c) + side * Math.PI / 2; this.group.add(g);
    }
    const m = createVehicleModel('shark', 0x2b3b52, 0x2b3b52, false, true), k = new Ski(); k.vz = 26;
    m.root.scale.setScalar(3.4); m.root.visible = false; this.hunter = { k, m, tick: () => {} }; this.group.add(m.root);
  }

  /** Neige marine : poussières claires près de la surface, plancton lumineux au fond. */
  private plankton() {
    const n = 1500, p = new Float32Array(n * 3).map(() => R() * 60), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.snow = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: CLOCK, uC: { value: new THREE.Vector3() }, uDark: this.dark, uPx: { value: 600 } },
      vertexShader: `uniform float uT, uDark, uPx; uniform vec3 uC; varying vec3 vC;
        void main(){ float q = fract(position.x*7.31+position.z*3.17); vec3 p = position + vec3(sin(uT*.3+q*20.),-uT*.35+sin(uT*.5+q*9.),cos(uT*.25+q*15.)); p = uC + mod(p-uC+30.,60.) - 30.;
          vec4 m = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*m; float d = -m.z, near = smoothstep(.6,3.,d)*(1.-smoothstep(18.,30.,d));
          gl_PointSize = clamp((.05+.07*q)*(1.+uDark*.9)*uPx/d, 1., 26.);
          vec3 glow = mix(vec3(.1,1.,.9), vec3(.65,.3,1.), step(.6,q)); vC = mix(vec3(.5,.7,.75)*.42, glow*(.55+.45*sin(uT*2.+q*40.)), uDark)*near; }`,
      fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(vC*pow(max(0.,1.-d),1.6),1.); }',
    }));
    this.snow.frustumCulled = false; this.snow.renderOrder = 4; this.group.add(this.snow);
  }

  /** Feux d'artifice de l'arrivée : dix gerbes calculées par la carte graphique. */
  private fireworks() {
    const N = 10, per = 110, dir: number[] = [], id: number[] = [];
    for (let b = 0; b < N; b++) for (let i = 0; i < per; i++) { const u = R() * 2 - 1, a = R() * TAU, r = Math.sqrt(1 - u * u), k = 0.75 + R() * 0.35; dir.push(r * Math.cos(a) * k, u * k, r * Math.sin(a) * k); id.push(b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3)); g.setAttribute('burst', new THREE.Float32BufferAttribute(id, 1));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({
      // Couleur pleine au cœur, halo additif autour : visible aussi en plein jour
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, fog: false,
      uniforms: { uT: CLOCK, uPx: { value: 600 }, uO: { value: Array.from({ length: N }, () => new THREE.Vector4(0, 0, 0, 1e9)) } },
      vertexShader: `attribute float burst; uniform float uT, uPx; uniform vec4 uO[${N}]; varying vec4 vC;
        void main(){ vec4 o = uO[int(burst+.5)]; float a = uT-o.w, on = step(0.,a)*step(a,2.6); vec3 p = o.xyz + position*17.*(1.-exp(-a*2.4)) - vec3(0.,1.6*a*a,0.);
          vec4 m = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*m; gl_PointSize = on*clamp(1.15*uPx/-m.z,3.,30.);
          vec3 c = pow(.5+.5*cos(burst*2.1+vec3(0.,2.1,4.2)), vec3(1.6)); vC = vec4(c, pow(max(0.,1.-a/2.6),.8)*(.75+.25*sin(uT*40.+position.x*90.))); }`,
      fragmentShader: 'varying vec4 vC; void main(){ float d = max(0.,1.-length(gl_PointCoord-.5)*2.), k = smoothstep(.15,.6,d)*vC.a; gl_FragColor = vec4((vC.rgb*1.3+.5*smoothstep(.7,1.,d))*k + vC.rgb*d*d*vC.a*.5, k); }',
    }));
    p.visible = false; p.frustumCulled = false; p.renderOrder = 5; this.group.add(p);
    return p;
  }
  celebrate(p: { x: number; y: number; z: number; tx: number; tz: number }, t: number) {
    this.works.visible = true;
    this.works.material.uniforms.uO.value.forEach((o: THREE.Vector4, i: number) => { const lat = (i % 2 ? 1 : -1) * (10 + R() * 28), f = 15 + R() * 40; o.set(p.x - p.tz * lat + p.tx * f, p.y + 20 + R() * 14, p.z + p.tx * lat + p.tz * f, t + i * 0.42 + R() * 0.2); });
  }

  private birds(n: number, color: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.35, -0.12, 0, -0.35, 0.12, 0, -0.35, 0, 0, 0.2, -1.5, 0.45, -0.2, 0, 0, -0.15, 0, 0, 0.2, 0, 0, -0.15, 1.5, 0.45, -0.2], 3)); g.computeVertexNormals();
    const flocks = Array.from({ length: 4 }, (_, i) => { const p = at((i / 4) * TRACK_LENGTH, 40); return { x: p.x, z: p.z, y: Math.max(26, p.y + 14, groundHeight(p.x, p.z) + 14) }; }), q = Array.from({ length: n }, () => [R(), R(), R()]);
    this.instanced(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), n, (o, i, t) => {
      const f = flocks[i % 4], [a, b, c] = q[i], w = t * 0.22 + a * 1.4 + (i % 4) * 2, r = 26 + b * 22;
      o.position.set(f.x + Math.cos(w) * r, f.y + c * 9 + Math.sin(t + a * 9) * 0.8, f.z + Math.sin(w) * r);
      o.rotation.set(0, Math.atan2(-Math.sin(w), Math.cos(w)), 0); o.scale.set(1, Math.sin(t * 7 + a * 20) * 1.6, 1);
    });
  }

  /** Dauphins sauvages qui bondissent près du circuit. */
  private leaper(i: number) {
    const s0 = (i / 3) * TRACK_LENGTH + 60;
    this.wild('dolphin', 0x6fa3c8, (k, t) => {
      const u = t * 0.42 + i * 0.37, f = u % 1, hop = Math.floor(u), p = at(s0 + (hop % 5) * 22 + f * 15, (i % 2 ? 1 : -1) * 23);
      k.x = at(s0 + (hop % 5) * 22, (i % 2 ? 1 : -1) * 23).x + p.tx * f * 15; k.z = at(s0 + (hop % 5) * 22, (i % 2 ? 1 : -1) * 23).z + p.tz * f * 15;
      k.y = -2.6 + Math.sin(f * Math.PI) * 5.4; k.heading = headingOf(p); k.pitch = -Math.cos(f * Math.PI) * 0.95;
    });
  }

  private clouds(map: MapDef) {
    const puff = mergeGeometries([[0, 0, 0, 5], [5, -0.6, 1, 3.8], [-5, -0.8, -1, 4], [2, 2, -1, 3.6], [-2.4, 1.6, 1.4, 3.4], [8.4, -1.4, 0, 2.4], [-8.4, -1.6, 0, 2.6]].map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 2).scale(1, 0.72, 1).translate(x, y, z)))!;
    const c = new THREE.Color(...map.theme.cloudLit), at0 = Array.from({ length: 46 }, (_, i) => { const p = at((i / 46) * TRACK_LENGTH, (i % 2 ? 1 : -1) * (30 + R() * 70)); return { ...p, y: p.y + (R() - 0.55) * 34, k: 0.7 + R() * 1.3, a: R() * 6 }; });
    for (const p of at0) p.y = Math.max(p.y, groundHeight(p.x, p.z) + 12, 12);
    this.instanced(puff, new THREE.MeshLambertMaterial({ color: c, emissive: c.clone().multiplyScalar(0.28) }), at0.length, (o, i, t) => { const p = at0[i]; o.position.set(p.x + Math.sin(t * 0.05 + p.a) * 6, p.y, p.z); o.rotation.set(0, p.a, 0); o.scale.setScalar(p.k); });
  }

  private helicopter() {
    const g = new THREE.Group(), rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.08, 0.35), new THREE.MeshLambertMaterial({ color: 0x20262e })), small = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2, 0.2), rotor.material);
    g.add(new THREE.Mesh(join([[new THREE.SphereGeometry(1.4, 16, 12).scale(0.9, 0.95, 1.7), 0x1b2a40], [new THREE.SphereGeometry(1.36, 14, 10, 0, Math.PI, 0.6, 1.1).scale(0.92, 0.95, 1.74).translate(0, 0.05, 0.05), 0x7fc4e8], [new THREE.CylinderGeometry(0.2, 0.42, 5.4, 9).rotateX(Math.PI / 2).translate(0, 0.35, -4.4), 0x1b2a40], [new THREE.BoxGeometry(0.12, 1.7, 0.9).translate(0, 1, -7), 0xff8a1e], [new THREE.BoxGeometry(2.4, 0.1, 0.5).translate(0, 0.4, -6.4), 0xff8a1e], [new THREE.CylinderGeometry(0.16, 0.2, 0.9, 8).translate(0, 1.6, 0), 0x20262e], [new THREE.BoxGeometry(1.8, 0.16, 2.6).translate(0, 0.1, 0), 0xff8a1e],
      ...[-1, 1].flatMap((s): [THREE.BufferGeometry, number][] => [[new THREE.CylinderGeometry(0.07, 0.07, 3.8, 6).rotateX(Math.PI / 2).translate(s * 1, -1.75, 0.1), 0x20262e], [new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5).translate(s * 0.9, -1.35, 0.8), 0x20262e], [new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5).translate(s * 0.9, -1.35, -0.7), 0x20262e]])]), new THREE.MeshLambertMaterial({ vertexColors: true })), rotor, small);
    rotor.position.y = 2; small.position.set(0.2, 1.2, -7); g.scale.setScalar(1.3); this.group.add(g);
    this.spins.push({ o: rotor, axis: 'y', w: 26 }, { o: small, axis: 'x', w: 31 }); this.heli = g;
  }
  private heli: THREE.Group | null = null;
  private balloons(n: number) {
    const parts: [THREE.BufferGeometry, number][] = [], C = [0xff8a1e, 0xffffff, 0x1677ff, 0xffd23c];
    for (let i = 0; i < 12; i++) parts.push([new THREE.LatheGeometry([[0.9, -7], [2.6, -4.6], [4.7, -1], [5.2, 1.4], [4.4, 3.9], [2.5, 5.6], [0.02, 6.1]].map(([r, y]) => new THREE.Vector2(r, y)), 2, (i / 12) * TAU, TAU / 12), C[i % 4]]);
    parts.push([new THREE.CylinderGeometry(0.8, 0.65, 1.2, 8).translate(0, -9.4, 0), 0x8a5a30], ...[0, 1, 2, 3].map((i): [THREE.BufferGeometry, number] => [new THREE.CylinderGeometry(0.03, 0.03, 2, 4).translate(Math.cos(i * 1.57) * 0.7, -7.9, Math.sin(i * 1.57) * 0.7), 0x3a2a1a]));
    const spots = Array.from({ length: n }, (_, i) => { const p = at((i / n) * TRACK_LENGTH + 90, (i % 2 ? 1 : -1) * (75 + R() * 60)); return { ...p, y: 42 + R() * 30, k: R() * 9 }; });
    this.instanced(join(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), n, (o, i, t) => { const p = spots[i]; o.position.set(p.x + Math.sin(t * 0.05 + p.k) * 14, p.y + Math.sin(t * 0.2 + p.k) * 2, p.z + Math.cos(t * 0.04 + p.k) * 14); o.rotation.set(0, t * 0.05 + p.k, 0); o.scale.setScalar(1.5); });
  }
  /** Voiliers et vedettes en promenade, hors du circuit. */
  private boats(n: number) {
    const w = { h: 0, gx: 0, gz: 0, dt: 0 };
    for (let i = 0, tries = 0; i < n && tries < 400; tries++) {
      const c = at(R() * TRACK_LENGTH, (R() < 0.5 ? 1 : -1) * (46 + R() * 55));
      if (!clearOf(c.x, c.z, 40) || [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]].some(([a, b]) => groundHeight(c.x + a, c.z + b) > -3)) continue;
      const k0 = R() * 6, sail = i % 2 === 0;
      this.wild(sail ? 'sail' : 'boat', sail ? 0x1677ff : 0xe0182d, (k, t) => {
        const a = t * (sail ? 0.1 : 0.28) + k0; k.x = c.x + Math.cos(a) * 10; k.z = c.z + Math.sin(a) * 10; k.heading = -a;
        sampleWaves(k.x, k.z, t, w); k.y += (w.h - k.y) * 0.1; k.pitch = w.gz * 0.3; k.roll = Math.sin(t * 0.8 + k0) * 0.06;
      });
      if (sail) this.beasts[this.beasts.length - 1].m.root.scale.setScalar(1.7);
      i++;
    }
  }
  /** Navettes sur la voie aérienne et drones de course. */
  private traffic(map: MapDef) {
    const way = SKYWAY(map), pts = way.getSpacedPoints(500), n = 26;
    const pod = join([[new THREE.CapsuleGeometry(1.3, 5, 5, 14).rotateX(Math.PI / 2), 0xf4f8fc], [new THREE.CapsuleGeometry(1.32, 3.6, 4, 14).rotateX(Math.PI / 2).scale(1.01, 0.45, 1).translate(0, 0.35, 0.2), 0x1b3f66], [new THREE.BoxGeometry(2.72, 0.16, 5.6).translate(0, -0.35, 0), 0x35e0ff]]);
    this.instanced(pod, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.3 }), n, (o, i, t) => { const f = (((i / n) * 500 + t * 9) % 500 + 500) % 500, a = Math.floor(f), p = pts[a], q = pts[(a + 1) % 500]; o.position.lerpVectors(p, q, f - a); o.scale.setScalar(1); o.lookAt(o.position.x + q.x - p.x, o.position.y + q.y - p.y, o.position.z + q.z - p.z); });
    const drone = join([[new THREE.SphereGeometry(0.8, 12, 8).scale(1, 0.5, 1.3), 0xf4f8fc], [new THREE.SphereGeometry(0.4, 8, 6).translate(0, 0, 0.9), 0x35e0ff], ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]): [THREE.BufferGeometry, number] => [new THREE.TorusGeometry(0.55, 0.1, 6, 16).rotateX(Math.PI / 2).translate(x * 1.2, 0.1, z), 0x3a4a63])]);
    const ds = Array.from({ length: 22 }, (_, i) => ({ s: (i / 22) * TRACK_LENGTH, lat: (R() - 0.5) * 60, y: 13 + R() * 16, k: R() * 9 }));
    this.instanced(drone, lambert(), ds.length, (o, i, t) => { const d = ds[i], p = at(d.s, d.lat); o.position.set(p.x + Math.sin(t * 0.4 + d.k) * 8, p.y + d.y + Math.sin(t * 1.3 + d.k), p.z + Math.cos(t * 0.35 + d.k) * 8); o.rotation.set(0.1, t * 0.4 + d.k, 0); o.scale.setScalar(1.3); });
  }

  private rainfall() {
    const n = 900, p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (R() - 0.5) * 50, y = R() * 30, z = (R() - 0.5) * 50; p.set([x, y, z, x + 0.12, y + 0.9, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() } },
      // Les gouttes se répètent autour de la caméra
      vertexShader: 'uniform float uT; uniform vec3 uC; void main(){ vec3 p = position; float up = mod(float(gl_VertexID),2.)*.9; p.y -= up; p.x -= up*.133; p.y -= uT*34.; p = uC + mod(p-uC+vec3(25.,15.,25.), vec3(50.,30.,50.)) - vec3(25.,15.,25.); p.y += up; p.x += up*.133; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }',
      fragmentShader: 'void main(){ gl_FragColor = vec4(.75,.85,.95,.3); }',
    }));
    this.rain.frustumCulled = false; this.rain.renderOrder = 4; this.group.add(this.rain);
  }

  /** `px` : taille d'un mètre à un mètre, en pixels ; `dark` : obscurité des abysses, de 0 à 1. */
  update(t: number, dt: number, camera: THREE.Vector3, calm: boolean, me: Ski, race: Race | null, dark: number, px: number) {
    this.who = me; this.dark.value = dark;
    for (const { mesh, tick } of this.movers) {
      for (let i = 0; i < mesh.count; i++) { tick(this.o, i, t); this.o.updateMatrix(); mesh.setMatrixAt(i, this.o.matrix); }
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const b of this.beasts) { b.tick(b.k, t); b.m.update(b.k, dt, t); b.m.root.visible = Math.hypot(b.k.x - camera.x, b.k.z - camera.z) < 260; }
    for (const b of this.balls) { b.mesh.rotation.y = t * b.w; b.mesh.position.y = b.y + Math.sin(t * 0.3 + b.w * 9) * 1.2; }
    for (const s of this.spins) s.o.rotation[s.axis] = t * s.w;
    if (this.heli) { const a = t * 0.13; this.heli.position.set(Math.cos(a) * 190, 46 + Math.sin(t * 0.4) * 4, Math.sin(a) * 170); this.heli.rotation.set(0.16, -a, -0.14, 'YXZ'); }
    for (const m of this.follow) { const [x, z] = m.userData.off, S = 120; m.position.set(camera.x + ((((x - camera.x) % S) + S * 1.5) % S) - S / 2, 0, camera.z + ((((z - camera.z) % S) + S * 1.5) % S) - S / 2); }
    if (this.rain) { const u = (this.rain.material as THREE.ShaderMaterial).uniforms; u.uT.value = t % 1000; u.uC.value.copy(camera); }
    if (this.snow) { const u = this.snow.material.uniforms; u.uC.value.copy(camera); u.uPx.value = px; }
    this.works.material.uniforms.uPx.value = px;
    if (this.prey) {
      const list = race?.prey ?? [], o = this.o; let n = 0;
      for (const p of list) {
        if (p.off || n >= 400 || Math.abs(p.x - camera.x) > 150 || Math.abs(p.z - camera.z) > 150) continue;
        const dx = p.x - p.hx, dz = p.z - p.hz, k = p.school * 1.7;
        o.position.set(p.x, p.y + Math.sin(t * 2 + p.hx) * 0.15, p.z); o.rotation.set(0, Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, dz) : k + Math.sin(t * 0.8 + k) * 0.6, 0); o.scale.setScalar(1.15); o.updateMatrix(); this.prey.setMatrixAt(n++, o.matrix);
      }
      this.prey.count = n; this.prey.instanceMatrix.needsUpdate = true;
    }
    if (this.hunter) {
      const h = race?.hunter, { k, m } = this.hunter; m.root.visible = !!h;
      if (h) { k.x = h.x; k.y = h.y - 1.2; k.z = h.z; k.heading += Math.atan2(Math.sin(h.heading - k.heading), Math.cos(h.heading - k.heading)) * Math.min(1, dt * 5); m.update(k, dt, t); }
    }
    this.flash = Math.max(0, this.flash - dt * 3);
    if (this.storm && !calm && (this.nextFlash -= dt) < 0) { this.flash = 1; this.nextFlash = 5 + R() * 9; }
  }
}
