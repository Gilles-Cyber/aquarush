// Objets du circuit : départ, balises, panneaux, flèches au sol, tremplins, bonus, fusées.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Missile, Racer } from './race.ts';
import { MAP, groundHeight } from './terrain.ts';
import type { Pickup, PickupType, Sample } from './track.ts';
import { GATES, MODE, RAMPS, TRACK, TRACK_LENGTH, at, headingOf, makePickups } from './track.ts';
import { sampleWaves, sea } from './waves.ts';
import { createFinish } from './places.ts';
import { CLOCK, paint } from './world.ts';

const wave = { h: 0, gx: 0, gz: 0, dt: 0 };
interface Float { x: number; y: number; z: number; yaw: number; scale: number }
const FLOW = 14; // flèches affichées devant le joueur

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** Panneau de virage : trois chevrons pointant vers la droite. */
const chevrons = () => canvas(384, 160, (g) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, 384, 160); g.fillStyle = '#e8172c'; g.fillRect(9, 9, 366, 142); g.fillStyle = '#fff';
  for (let i = 0; i < 3; i++) { const x = 42 + i * 108; g.beginPath(); g.moveTo(x, 26); g.lineTo(x + 40, 26); g.lineTo(x + 92, 80); g.lineTo(x + 40, 134); g.lineTo(x, 134); g.lineTo(x + 52, 80); g.fill(); }
});
/** Chevron plat pointant vers +Z. */
const chevron = (w: number, l: number, t: number) => {
  const s = new THREE.Shape([[-w, -l], [0, l - t], [w, -l], [w, -l + t], [0, l], [-w, -l + t]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
};

export class Course {
  readonly group = new THREE.Group();
  private lambert = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private floats: { mesh: THREE.InstancedMesh; spots: Float[]; tilt: number }[] = [];
  private items = new Map<PickupType, { mesh: THREE.InstancedMesh; index: number[] }>();
  private bubbles: { mesh: THREE.InstancedMesh; index: number[] };
  private beacons = new THREE.Group();
  private beaconMat: THREE.ShaderMaterial;
  private hoops: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private start: THREE.Group;
  private flow: THREE.InstancedMesh;
  private rockets: THREE.InstancedMesh;
  private blasts: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number }[] = [];
  private o = new THREE.Object3D();
  private c = new THREE.Color();

  constructor() {
    const dry = MODE === 'sea';
    // Balises des deux côtés, sur toute la longueur
    const buoy = (a: number, b: number) => mergeGeometries([
      paint(new THREE.SphereGeometry(1, 14, 9).scale(1, 0.8, 1), a),
      paint(new THREE.CylinderGeometry(1.01, 1.01, 0.26, 14, 1, true), 0xffffff),
      paint(new THREE.CylinderGeometry(0.09, 0.13, 1.5, 6).translate(0, 1.4, 0), 0xf0f0f0),
      paint(new THREE.SphereGeometry(0.22, 8, 6).translate(0, 2.2, 0), b),
    ])!;
    const arch = MAP.arch, free = (p: { x: number; z: number }) => !arch || Math.hypot(p.x - arch.x, p.z - arch.z) > 34;
    const spots: Float[] = [];
    for (let s = 20; s < TRACK_LENGTH; s += dry ? 42 : 30) for (const lat of [-19, 19]) {
      const p = at(s, lat);
      if (free(p) && (dry ? groundHeight(p.x, p.z) < -2.5 : groundHeight(p.x, p.z) < p.y - 1.5)) spots.push({ x: p.x, y: p.y, z: p.z, yaw: 0, scale: 1.1 });
    }
    this.float(buoy(0xff5a14, 0xffd23c), spots, 1.3);
    const R = MAP.reef;
    if (R && dry) {
      const mx = (R.x0 + R.x1) / 2 + 10, mz = (R.z0 + R.z1) / 2;
      this.float(buoy(0x12b86a, 0xb8ffce), [-1, 1].flatMap((i) => [-1, 1].map((j) => ({ x: mx + i * 13, y: 0, z: mz + j * 26, yaw: 0, scale: 1.4 }))), 1.3);
    }

    // Panneaux fléchés à l'extérieur des virages
    const turns: { p: Sample; right: boolean }[] = [];
    for (let s = 0, last = -99; s < TRACK_LENGTH; s += 3) {
      const p = at(s), b = at(s + 12).bend + p.bend;
      if (Math.abs(b) < 0.3 || s - last < 24) continue;
      const q = at(s + 6, b > 0 ? -22 : 22);
      if (!free(q) || groundHeight(q.x, q.z) > (dry ? 1.5 : q.y - 2)) continue;
      last = s; turns.push({ p: q, right: b > 0 });
    }
    const post = mergeGeometries([paint(new THREE.CylinderGeometry(0.2, 0.2, dry ? 6 : 2, 8).translate(-2.4, dry ? 1.2 : 1, -0.12), 0xe9eef2), paint(new THREE.CylinderGeometry(0.2, 0.2, dry ? 6 : 2, 8).translate(2.4, dry ? 1.2 : 1, -0.12), 0xe9eef2), paint(new THREE.BoxGeometry(7.6, 3.3, 0.16).translate(0, 4.2, -0.12), 0x12386b), paint(new THREE.CapsuleGeometry(0.7, 5.4, 4, 10).rotateZ(Math.PI / 2).translate(0, 0, -0.12), 0xff6a14)])!;
    const face = (p: Sample) => headingOf(p) + Math.PI;
    this.float(post, turns.map(({ p }) => ({ ...p, yaw: face(p), scale: 1.15 })), 0);
    const sign = new THREE.MeshBasicMaterial({ map: chevrons() });
    for (const right of [true, false]) this.float(new THREE.PlaneGeometry(7.4, 3.1).rotateZ(right ? 0 : Math.PI).translate(0, 4.2, 0), turns.filter((t) => t.right === right).map(({ p }) => ({ ...p, yaw: face(p), scale: 1.15 })), 0, sign);

    // Tremplins : le plan incliné correspond exactement à la physique
    if (RAMPS.length) {
      const r = RAMPS[0], w = r.half, l = r.len / 2, h = r.height, deck: THREE.BufferGeometry[] = [];
      const quad = (p: number[][], color: number) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([p[0], p[1], p[2], p[0], p[2], p[3]].flat(), 3));
        g.computeVertexNormals();
        deck.push(paint(g, color));
      };
      for (let i = 0; i < 6; i++) {
        const a = i / 6, b = (i + 1) / 6, y = (t: number) => t * h + 0.12, z = (t: number) => (t - 0.5) * 2 * l;
        quad([[-w, y(a), z(a)], [-w, y(b), z(b)], [w, y(b), z(b)], [w, y(a), z(a)]], i % 2 ? 0xffffff : 0xff6a14);
      }
      quad([[-w, h + 0.12, l], [-w, -1, l], [w, -1, l], [w, h + 0.12, l]], 0x12386b);
      for (const s of [-w, w]) quad([[s, 0.12, -l], [s, h + 0.12, l], [s, -1, l], [s, -1, -l]], 0x1c56a0);
      this.float(mergeGeometries(deck)!, RAMPS.map((p) => ({ x: p.x, y: 0, z: p.z, yaw: headingOf(p), scale: 1 })), 0);
    }

    // Arche de départ et d'arrivée, avec ses tribunes
    this.start = createFinish(MODE, CLOCK);
    this.start.position.set(GATES[0].x, dry ? 0 : GATES[0].y - 5, GATES[0].z); this.start.rotation.y = headingOf(GATES[0]);
    this.group.add(this.start);

    // Checkpoints : faisceaux sur l'eau, anneaux sous l'eau et en vol
    this.beaconMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vY; uniform float uT; void main(){ float k = pow(1.-vY/16.,1.6)*(.65+.35*sin(vY*1.6-uT*7.)); gl_FragColor = vec4(vec3(1.,.72,.12)*k,1.); }',
    });
    if (dry) for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 16, 14, 1, true).translate(0, 8, 0), this.beaconMat);
      m.position.x = s * 17; m.renderOrder = 3; this.beacons.add(m);
    } else for (const g of GATES.slice(1)) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(13, 0.55, 10, 48), new THREE.MeshBasicMaterial({ color: 0x35c9ff }));
      m.position.set(g.x, g.y, g.z); m.rotation.y = headingOf(g); this.hoops.push(m); this.group.add(m);
    }
    this.group.add(this.beacons);

    // Flèches continues qui coulent vers l'avant
    // Liseré sombre : lisibles sur l'écume comme sur l'eau claire
    const arrow = mergeGeometries([paint(chevron(2.9, 1.95, 1.75).translate(0, -0.05, 0), 0x04122a), paint(chevron(2.4, 1.6, 1.2), 0xffffff)])!;
    this.flow = new THREE.InstancedMesh(arrow, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, toneMapped: false }), FLOW);
    this.flow.frustumCulled = false; this.flow.renderOrder = 2; this.flow.visible = false;
    for (let i = 0; i < FLOW; i++) this.flow.setColorAt(i, this.c.set(0xffffff));
    this.group.add(this.flow);

    // Bonus
    const spikes = [paint(new THREE.SphereGeometry(0.95, 14, 10), 0x2a2f3a)];
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]]) {
      const g = new THREE.ConeGeometry(0.22, 0.6, 7).translate(0, 1.15, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z).normalize()));
      spikes.push(paint(g, 0xff2a2a));
    }
    const bright = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x555555, side: THREE.DoubleSide });
    const solid = (pts: number[][], d: number) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
    const join = (l: [THREE.BufferGeometry, number][]) => mergeGeometries(l.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)))!;
    const missile = () => join([[new THREE.CylinderGeometry(0.26, 0.26, 1.2, 12), 0xf4f6f8], [new THREE.ConeGeometry(0.26, 0.5, 12).translate(0, 0.85, 0), 0xe8172c], ...[0, 1, 2, 3].map((i): [THREE.BufferGeometry, number] => [new THREE.BoxGeometry(0.5, 0.4, 0.06).translate(0.3, -0.5, 0).rotateY((i * Math.PI) / 2), 0xe8172c]), [new THREE.ConeGeometry(0.2, 0.5, 10).rotateX(Math.PI).translate(0, -0.85, 0), 0xffb43c]]);
    const geo: [PickupType, THREE.BufferGeometry, THREE.Material][] = [
      ['coin', new THREE.CylinderGeometry(0.75, 0.75, 0.16, 18).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.25, metalness: 0.55, emissive: 0x7a4a00 })],
      ['mine', mergeGeometries(spikes)!, this.lambert],
      ['rocket', missile().rotateZ(-0.5), bright],
      ['speed', join([[solid([[0.25, 1.1], [-0.6, -0.1], [-0.08, -0.1], [-0.3, -1.1], [0.6, 0.22], [0.08, 0.22]].map(([x, y]) => [x * 1.25, y * 1.1]), 0.3), 0xe4fbff], [new THREE.TorusGeometry(1.35, 0.09, 8, 40), 0x35c9ff]]), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.5, 2.2), vertexColors: true })],
      ['jetpack', join([-1, 1].flatMap((s): [THREE.BufferGeometry, number][] => [[new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(s * 0.32, 0.15, 0), 0xff7a1e], [new THREE.CylinderGeometry(0.29, 0.29, 0.14, 12).translate(s * 0.32, 0.35, 0), 0xffffff], [new THREE.ConeGeometry(0.22, 0.55, 10).rotateX(Math.PI).translate(s * 0.32, -0.8, 0), 0x6fe4ff]])), bright],
      ['shield', join([[solid([[0, 1], [0.8, 0.65], [0.72, -0.2], [0, -1], [-0.72, -0.2], [-0.8, 0.65]], 0.26), 0x3df09a], [solid([[0, 0.66], [0.5, 0.44], [0.44, -0.12], [0, -0.62], [-0.44, -0.12], [-0.5, 0.44]], 0.34), 0xffffff]]), bright],
      ['pad', dry ? mergeGeometries([-1.6, 0, 1.6].map((z) => chevron(2.8, 1.1, 0.9).translate(0, 0, z)))! : new THREE.TorusGeometry(3.4, 0.3, 8, 36), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.35, 0.06), side: THREE.DoubleSide })],
    ];
    const all = makePickups(), icons: number[] = [];
    for (const [type, g, m] of geo) {
      const index = all.flatMap((p, i) => (p.type === type ? [i] : []));
      if (type !== 'coin' && type !== 'mine' && type !== 'pad') icons.push(...index);
      const mesh = new THREE.InstancedMesh(g, m, index.length);
      mesh.frustumCulled = false;
      this.items.set(type, { mesh, index });
      this.group.add(mesh);
    }
    const shell = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN, vV; void main(){ vec4 m = modelViewMatrix*instanceMatrix*vec4(position,1.); vN = normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix*m; }',
      fragmentShader: 'varying vec3 vN, vV; void main(){ float f = pow(1.-abs(dot(vN,vV)),2.); gl_FragColor = vec4(vec3(.25,.75,1.2)*(f*1.25+.1),1.); }',
    });
    this.bubbles = { mesh: new THREE.InstancedMesh(new THREE.SphereGeometry(1.75, 18, 12), shell, icons.length), index: icons };
    this.bubbles.mesh.frustumCulled = false; this.bubbles.mesh.renderOrder = 3; this.group.add(this.bubbles.mesh);

    // Fusées tirées et explosions
    this.rockets = new THREE.InstancedMesh(missile().rotateX(Math.PI / 2), bright, 10);
    this.rockets.frustumCulled = false; this.rockets.count = 0; this.group.add(this.rockets);
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      mesh.visible = false; mesh.renderOrder = 3; this.blasts.push({ mesh, age: 9 }); this.group.add(mesh);
    }
  }

  private float(g: THREE.BufferGeometry, spots: Float[], tilt: number, mat: THREE.Material = this.lambert) {
    const mesh = new THREE.InstancedMesh(g, mat, spots.length);
    mesh.frustumCulled = false;
    this.floats.push({ mesh, spots, tilt });
    this.group.add(mesh);
  }

  blast(x: number, y: number, z: number) {
    const b = this.blasts.reduce((a, c) => (c.age > a.age ? c : a));
    b.age = 0; b.mesh.position.set(x, y, z);
  }

  update(t: number, dt: number, pickups: Pickup[], next: Sample | null, racer: Racer | null, missiles: Missile[]) {
    const o = this.o, dry = MODE === 'sea';
    for (const { mesh, spots, tilt } of this.floats) {
      spots.forEach((s, i) => {
        if (dry) sampleWaves(s.x, s.z, t, wave);
        o.position.set(s.x, dry ? wave.h + tilt * 0.12 : s.y + Math.sin(t + i) * 0.3, s.z);
        o.rotation.set(dry ? wave.gz * tilt : 0, s.yaw, dry ? -wave.gx * tilt : 0);
        o.scale.setScalar(s.scale);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    const put = (p: Pickup, lift: number) => { if (dry) sampleWaves(p.x, p.z, t, wave); o.position.set(p.x, dry ? wave.h + lift : p.y, p.z); };
    for (const [type, { mesh, index }] of this.items) {
      const pad = type === 'pad';
      index.forEach((k, i) => {
        const p = pickups[k];
        put(p, type === 'coin' ? 1.1 : type === 'mine' ? 0.2 : pad ? 0.28 : 1.9);
        o.rotation.set(0, pad ? Math.atan2(p.tx, p.tz) : t * (type === 'mine' ? 0.4 : 2.2) + k, 0);
        o.scale.setScalar(p.off ? 0 : pad ? 1 + 0.06 * Math.sin(t * 7) : type === 'coin' || type === 'mine' ? 1 : 1.15);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.bubbles.index.forEach((k, i) => { put(pickups[k], 1.9); o.rotation.set(0, 0, 0); o.scale.setScalar(pickups[k].off ? 0 : 1); o.updateMatrix(); this.bubbles.mesh.setMatrixAt(i, o.matrix); });
    this.bubbles.mesh.instanceMatrix.needsUpdate = true;

    if (dry) this.start.position.y = sea.tide;
    this.beacons.visible = next !== null;
    if (next) {
      this.beacons.position.set(next.x, sea.tide - 1, next.z);
      this.beacons.rotation.y = headingOf(next);
      this.beaconMat.uniforms.uT.value = t;
    }
    this.hoops.forEach((h, i) => { const on = next === GATES[i + 1]; h.material.color.set(on ? 0xffc02a : 0x2a8fc0); h.scale.setScalar(on ? 1 + 0.03 * Math.sin(t * 6) : 1); });

    // Flèches : fixes sur le parcours, une onde lumineuse les parcourt ; rouges à contresens
    this.flow.visible = racer !== null;
    if (racer) {
      const k = racer.ski, n = TRACK.length, gap = 9, wrong = racer.wrong > 0.5;
      let best = 1e9, idx = 0;
      const from = racer.idx < 0 ? 0 : racer.idx - 3, to = racer.idx < 0 ? n : racer.idx + 4;
      for (let i = from; i < to; i++) { const p = TRACK[(i + n) % n], d = (p.x - k.x) ** 2 + (p.z - k.z) ** 2; if (d < best) { best = d; idx = (i + n) % n; } }
      // Elles naissent devant le joueur puis rejoignent la trajectoire idéale
      const T = TRACK[idx], lat = Math.max(-11, Math.min(11, -(k.x - T.x) * T.tz + (k.z - T.z) * T.tx)), near = (i: number) => Math.max(0, 1 - i / 7) * 0.8;
      const first = Math.ceil((TRACK[idx].s + 7) / gap);
      for (let i = 0; i < FLOW; i++) {
        const s = (first + i) * gap, p = at(s, lat * near(i)), q = at(s + 6), glow = 0.6 + 0.4 * Math.max(0, Math.sin(t * 9 - (first + i) * 0.9)) ** 2;
        if (dry) sampleWaves(p.x, p.z, t, wave);
        o.position.set(p.x, dry ? wave.h + 0.45 : p.y - 3, p.z);
        o.rotation.set(dry ? 0 : -Math.atan2(q.y - p.y, 6), headingOf(p), 0, 'YXZ');
        o.scale.setScalar(Math.min(1, (FLOW - i) / 3));
        o.updateMatrix(); this.flow.setMatrixAt(i, o.matrix);
        this.flow.setColorAt(i, this.c.setRGB(1, wrong ? 0.03 : 0.62, 0.02).multiplyScalar(glow));
      }
      o.rotation.order = 'XYZ';
      this.flow.instanceMatrix.needsUpdate = this.flow.instanceColor!.needsUpdate = true;
    }

    this.rockets.count = Math.min(missiles.length, 10);
    missiles.slice(0, 10).forEach((m, i) => { o.position.set(m.x, m.y, m.z); o.rotation.set(0, 0, 0); o.scale.setScalar(1.3); o.lookAt(m.x + m.vx, m.y + m.vy, m.z + m.vz); o.updateMatrix(); this.rockets.setMatrixAt(i, o.matrix); });
    this.rockets.instanceMatrix.needsUpdate = true;
    for (const b of this.blasts) {
      b.age += dt; b.mesh.visible = b.age < 0.6;
      const k = b.age / 0.6; b.mesh.scale.setScalar(1.5 + 6 * Math.sqrt(k));
      b.mesh.material.color.setRGB(2.4 * (1 - k), 1.1 * (1 - k) ** 1.6, 0.3 * (1 - k) ** 3);
    }
  }
}
