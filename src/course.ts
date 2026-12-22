// Objets du circuit : portiques, bouées, tremplins, bonus, pièces et mines.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Pickup, PickupType } from './track.ts';
import { GATES, RAMPS, TRACK_LENGTH, at, headingOf, makePickups } from './track.ts';
import { ARCH, REEF, groundHeight } from './terrain.ts';
import { sampleWaves, sea } from './waves.ts';
import { paint } from './world.ts';

const lambert = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const wave = { h: 0, gx: 0, gz: 0, dt: 0 };
interface Float { x: number; z: number; yaw: number; scale: number }

function banner(text: string, w: number, h: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, q = h / 4;
  g.fillStyle = '#071a33'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < w / q; x++) if ((x < 6 || x >= w / q - 6)) { g.fillStyle = (x + y) % 2 ? '#fff' : '#10151f'; g.fillRect(x * q, y * q, q, q); }
  g.fillStyle = '#ffd23c'; g.font = `italic 900 ${h * 0.72}px "Arial Black", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h * 0.54);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Course {
  readonly group = new THREE.Group();
  private floats: { mesh: THREE.InstancedMesh; spots: Float[] }[] = [];
  private items = new Map<PickupType, { mesh: THREE.InstancedMesh; index: number[] }>();
  private beacons = new THREE.Group();
  private beaconMat: THREE.ShaderMaterial;
  private start = new THREE.Group();
  private o = new THREE.Object3D();

  constructor() {
    // Bouées : orange le long du circuit, vertes pour le raccourci du récif
    const buoy = (a: number, b: number) => mergeGeometries([
      paint(new THREE.SphereGeometry(1, 14, 9).scale(1, 0.8, 1), a),
      paint(new THREE.CylinderGeometry(1.01, 1.01, 0.26, 14, 1, true), 0xffffff),
      paint(new THREE.CylinderGeometry(0.09, 0.13, 1.5, 6).translate(0, 1.4, 0), 0xf0f0f0),
      paint(new THREE.SphereGeometry(0.22, 8, 6).translate(0, 2.2, 0), b),
    ])!;
    const spots: Float[] = [];
    for (let s = 20; s < TRACK_LENGTH; s += 42) for (const lat of [-19, 19]) {
      const p = at(s, lat);
      if (groundHeight(p.x, p.z) < -2.5 && Math.hypot(p.x - ARCH.x, p.z - ARCH.z) > 34) spots.push({ x: p.x, z: p.z, yaw: 0, scale: 1.1 });
    }
    this.float(buoy(0xff5a14, 0xffd23c), spots);
    const mx = (REEF.x0 + REEF.x1) / 2 + 10, mz = (REEF.z0 + REEF.z1) / 2;
    this.float(buoy(0x12b86a, 0xb8ffce), [-1, 1].flatMap((i) => [-1, 1].map((j) => ({ x: mx + i * 13, z: mz + j * 26, yaw: 0, scale: 1.4 }))));

    // Tremplins : le plan incliné correspond exactement à la physique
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
    this.float(mergeGeometries(deck)!, RAMPS.map((p) => ({ x: p.x, z: p.z, yaw: headingOf({ ...p, s: 0 }), scale: 1 })), false);

    // Portique de départ
    const legs: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      legs.push(paint(new THREE.CylinderGeometry(1.1, 1.3, 13, 12).translate(s * 20, 5, 0), 0xff6a14), paint(new THREE.CylinderGeometry(1.14, 1.2, 2, 12).translate(s * 20, 4, 0), 0xffffff));
      legs.push(paint(new THREE.CylinderGeometry(2.6, 2.9, 1.2, 14).translate(s * 20, -0.2, 0), 0x12386b));
    }
    legs.push(paint(new THREE.BoxGeometry(42, 0.5, 1.4).translate(0, 12.6, 0), 0xff6a14));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(38, 3.6), new THREE.MeshBasicMaterial({ map: banner('AQUA RUSH', 1216, 116), side: THREE.FrontSide }));
    sign.position.y = 10.5; sign.rotation.y = Math.PI;
    const back = sign.clone(); back.rotation.y = 0; back.position.z = 0.1;
    this.start.add(new THREE.Mesh(mergeGeometries(legs)!, lambert), sign, back);
    this.start.position.set(GATES[0].x, 0, GATES[0].z); this.start.rotation.y = headingOf(GATES[0]);
    this.group.add(this.start);

    // Deux faisceaux signalent le prochain checkpoint
    this.beaconMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vY; uniform float uT; void main(){ float k = pow(1.-vY/16.,1.6)*(.65+.35*sin(vY*1.6-uT*7.)); gl_FragColor = vec4(vec3(1.,.72,.12)*k,1.); }',
    });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 16, 14, 1, true).translate(0, 8, 0), this.beaconMat);
      m.position.x = s * 17; m.renderOrder = 3; this.beacons.add(m);
    }
    this.group.add(this.beacons);

    // Objets à ramasser
    const spikes = [paint(new THREE.SphereGeometry(0.95, 14, 10), 0x2a2f3a)];
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]]) {
      const g = new THREE.ConeGeometry(0.22, 0.6, 7).translate(0, 1.15, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z).normalize()));
      spikes.push(paint(g, 0xff2a2a));
    }
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.25, metalness: 0.55, emissive: 0x7a4a00 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x35c9ff, roughness: 0.1, transparent: true, opacity: 0.72, emissive: 0x0a6fb0, flatShading: true });
    const energy = new THREE.MeshBasicMaterial({ color: 0x2ab8ff });
    const geo: [PickupType, THREE.BufferGeometry, THREE.Material][] = [
      ['coin', new THREE.CylinderGeometry(0.75, 0.75, 0.16, 18).rotateX(Math.PI / 2), gold],
      ['box', new THREE.OctahedronGeometry(1.35, 0), glass],
      ['mine', mergeGeometries(spikes)!, lambert],
      ['ring', new THREE.TorusGeometry(3.3, 0.24, 8, 36), energy],
    ];
    const all = makePickups();
    for (const [type, g, m] of geo) {
      const index = all.flatMap((p, i) => (p.type === type ? [i] : []));
      const mesh = new THREE.InstancedMesh(g, m, index.length);
      mesh.frustumCulled = false;
      this.items.set(type, { mesh, index });
      this.group.add(mesh);
    }
  }

  private float(g: THREE.BufferGeometry, spots: Float[], tilt = true) {
    const mesh = new THREE.InstancedMesh(g, lambert, spots.length);
    mesh.frustumCulled = false; mesh.userData.tilt = tilt;
    this.floats.push({ mesh, spots });
    this.group.add(mesh);
  }

  update(t: number, pickups: Pickup[], next: { x: number; z: number; tx: number; tz: number; s: number } | null) {
    const o = this.o;
    for (const { mesh, spots } of this.floats) {
      spots.forEach((s, i) => {
        sampleWaves(s.x, s.z, t, wave);
        const k = mesh.userData.tilt ? 1.3 : 0;
        o.position.set(s.x, wave.h + (k ? 0.15 : 0), s.z);
        o.rotation.set(wave.gz * k, s.yaw, -wave.gx * k);
        o.scale.setScalar(s.scale);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    const lift = { coin: 1.1, box: 1.7, mine: 0.2, ring: 2 };
    for (const [type, { mesh, index }] of this.items) {
      index.forEach((k, i) => {
        const p = pickups[k];
        sampleWaves(p.x, p.z, t, wave);
        o.position.set(p.x, wave.h + lift[type], p.z);
        o.rotation.set(0, type === 'ring' ? Math.atan2(p.tx, p.tz) : t * (type === 'mine' ? 0.4 : 2.4) + k, 0);
        o.scale.setScalar(p.off ? 0 : type === 'ring' ? 1 + 0.04 * Math.sin(t * 6) : 1);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.start.position.y = sea.tide;
    this.beacons.visible = next !== null;
    if (next) {
      this.beacons.position.set(next.x, sea.tide - 1, next.z);
      this.beacons.rotation.y = Math.atan2(next.tx, next.tz);
      this.beaconMat.uniforms.uT.value = t;
    }
  }
}
