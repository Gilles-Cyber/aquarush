// Véhicules et pilotes, construits par code (avant +Z). Remplaçables plus tard par des modèles glTF.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  g.computeVertexNormals();
  return g;
}


export interface VehicleModel { root: THREE.Group; update(ski: Ski, dt: number, t: number): void; dispose(): void }

const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.08, side: THREE.DoubleSide });
const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 vN, vV; varying float vY; void main(){ vec4 m = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-m.xyz); vY = position.y; gl_Position = projectionMatrix*m; }',
  fragmentShader: 'varying vec3 vN, vV; varying float vY; void main(){ float f = pow(1.-abs(dot(vN,vV)),2.2); gl_FragColor = vec4(vec3(.15,.65,1.)*(f*1.3+.07+.08*step(.9,fract(vY*5.))),1.); }',
});
const flameMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: 'varying float vK; void main(){ vK = 1.+position.z/2.4; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying float vK; void main(){ float k = clamp(vK,0.,1.); gl_FragColor = vec4(mix(vec3(.45,.05,1.), vec3(.05,.55,1.), k)*k*1.2 + vec3(.6)*pow(k,9.),1.); }',
});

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
    const mesh = new THREE.Mesh(mergeGeometries(this.list)!, skin);
    mesh.castShadow = mesh.receiveShadow = shadow;
    this.add(mesh);
    this.list = [];
    return this;
  }
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

function rider(accent: number, seated: boolean): { legs: (p: Part) => void; torso: Part; head: Part } {
  const torso = new Part(), head = new Part();
  torso.limb(V(0, 0.06, 0), V(0, 0.5, 0.2), 0.19, SUIT).limb(V(0, 0.26, 0.1), V(0, 0.46, 0.19), 0.215, accent);
  for (const s of [-1, 1]) {
    if (seated) torso.limb(V(s * 0.22, 0.52, 0.22), V(s * 0.42, 0.3, 0.48), 0.07, accent).limb(V(s * 0.42, 0.3, 0.48), V(s * 0.38, 0.2, 0.9), 0.06, SUIT);
    else torso.limb(V(s * 0.24, 0.52, 0.2), V(s * 0.6, 0.38, 0.2), 0.07, accent).limb(V(s * 0.6, 0.38, 0.2), V(s * 0.86, 0.5, 0.4), 0.06, SUIT);
  }
  head.position.set(0, 0.76, seated ? 0.34 : 0.26);
  head.put(new THREE.SphereGeometry(0.175, 16, 12), 0xf2f4f7, (g) => g.scale(1, 1.05, 1.15))
    .put(new THREE.SphereGeometry(0.178, 16, 8, 0, Math.PI, 1.0, 0.8), GLASS, (g) => { g.scale(1, 1.05, 1.17); g.translate(0, 0, 0.012); })
    .put(box(0.05, 0.03, 0.34), accent, (g) => g.translate(0, 0.18, -0.02));
  torso.add(head);
  return {
    torso, head,
    legs: (p) => { for (const s of [-1, 1]) p.limb(V(s * 0.17, 0.74, -0.55), V(s * 0.38, 0.7, 0), 0.105, SUIT).limb(V(s * 0.38, 0.68, 0), V(s * 0.42, 0.34, -0.36), 0.085, SUIT).limb(V(s * 0.42, 0.29, -0.38), V(s * 0.42, 0.28, -0.16), 0.07, accent); },
  };
}

export function createVehicleModel(id: VehicleId, color: number, accent: number, shadow: boolean): VehicleModel {
  const root = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group(), hull = new Part();
  root.rotation.order = 'YXZ';
  pivot.position.y = 0.55; body.position.y = -0.55;
  root.add(pivot); pivot.add(body); body.add(hull);
  const man = rider(accent, id !== 'hover'), torso = man.torso, bars = new Part(), jets: THREE.Vector3[] = [];
  let seat = V(0, 0.74, -0.55), size = 1.75;
  body.add(torso, bars);

  if (id === 'jetski') {
    hull.put(loft([[-1.55, 0.52, -0.2, 0.08, 0.16, 0.18], [-0.9, 0.6, -0.26, 0.08, 0.2, 0.22], [0.2, 0.6, -0.26, 0.12, 0.26, 0.28], [1.0, 0.47, -0.16, 0.22, 0.36, 0.38], [1.6, 0.22, 0.08, 0.34, 0.42, 0.44], [1.86, 0.03, 0.3, 0.4, 0.43, 0.44]]), BLACK)
      .put(loft([[-1.5, 0.4, 0.12, 0.2, 0.3, 0.33], [-0.8, 0.46, 0.12, 0.24, 0.36, 0.4], [0.1, 0.5, 0.14, 0.32, 0.5, 0.56], [0.65, 0.47, 0.2, 0.42, 0.66, 0.78], [1.15, 0.32, 0.3, 0.46, 0.6, 0.66], [1.72, 0.06, 0.4, 0.46, 0.48, 0.5]]), color)
      .put(loft([[-1.35, 0.17, 0.3, 0.44, 0.52, 0.55], [-0.75, 0.2, 0.36, 0.5, 0.6, 0.62], [-0.1, 0.17, 0.42, 0.56, 0.66, 0.68], [0.3, 0.12, 0.5, 0.6, 0.68, 0.7]]), BLACK)
      .put(new THREE.PlaneGeometry(0.62, 0.4), GLASS, (g) => g.rotateX(-0.95).translate(0, 0.92, 0.72))
      .put(new THREE.CylinderGeometry(0.15, 0.19, 0.3, 12), 0x3a404c, (g) => g.rotateX(Math.PI / 2).translate(0, 0, -1.62));
    for (const s of [-1, 1]) hull.put(box(0.05, 0.15, 1.5), accent, (g) => g.rotateZ(s * 0.35).rotateX(-0.08).translate(s * 0.53, 0.25, -0.25));
    man.legs(hull);
    bars.position.set(0, 0.82, 0.42);
    bars.put(new THREE.CylinderGeometry(0.03, 0.03, 0.86, 8), BLACK, (g) => g.rotateZ(Math.PI / 2).translate(0, 0.12, 0)).put(new THREE.CylinderGeometry(0.05, 0.07, 0.24, 8), BLACK);
    jets.push(V(0, 0.04, -1.75));
  } else if (id === 'boat') {
    hull.put(loft([[-2.5, 0.92, -0.25, 0.12, 0.34, 0.36], [-1.2, 1.0, -0.34, 0.14, 0.42, 0.44], [0.5, 0.95, -0.32, 0.2, 0.5, 0.54], [1.8, 0.66, -0.16, 0.34, 0.56, 0.62], [2.7, 0.3, 0.1, 0.48, 0.6, 0.64], [3.25, 0.03, 0.42, 0.56, 0.6, 0.61]]), color)
      .put(loft([[-2.52, 0.7, -0.36, -0.1, 0.0, 0.02], [0.5, 0.74, -0.42, -0.06, 0.06, 0.08], [2.2, 0.36, -0.16, 0.12, 0.2, 0.22], [2.9, 0.05, 0.12, 0.26, 0.3, 0.31]]), 0xeef1f5)
      .put(loft([[-0.1, 0.62, 0.4, 0.5, 0.62, 0.66], [0.55, 0.62, 0.44, 0.6, 0.92, 1.0], [1.3, 0.42, 0.5, 0.6, 0.7, 0.72], [1.9, 0.1, 0.54, 0.6, 0.63, 0.64]]), GLASS)
      .put(box(1.1, 0.12, 1.2), BLACK, (g) => g.translate(0, 0.46, -0.6))
      .put(box(0.7, 0.5, 0.14), accent, (g) => g.rotateX(-0.15).translate(0, 0.72, -0.98))
      .put(loft([[-2.35, 0.5, 0.36, 0.44, 0.6, 0.64], [-1.7, 0.56, 0.36, 0.5, 0.78, 0.86], [-1.15, 0.4, 0.38, 0.5, 0.66, 0.7]]), BLACK)
      .put(box(1.9, 0.06, 0.42), color, (g) => g.rotateX(-0.12).translate(0, 1.24, -2.25))
      .put(box(0.12, 0.05, 2.6), 0xffffff, (g) => g.rotateX(-0.06).translate(0, 0.62, 1.75));
    for (const s of [-1, 1]) hull.put(box(0.07, 0.8, 0.34), BLACK, (g) => g.rotateX(0.2).translate(s * 0.72, 0.84, -2.15))
      .put(box(0.05, 0.12, 3.4), accent, (g) => g.rotateX(-0.045).translate(s * 0.97, 0.26, -0.7))
      .put(new THREE.CylinderGeometry(0.17, 0.2, 0.35, 12), 0x3a404c, (g) => g.rotateX(Math.PI / 2).translate(s * 0.42, 0.06, -2.6));
    seat = V(0, 0.42, -0.62); size = 2.7;
    bars.position.set(0, 0.66, 0.2);
    bars.put(new THREE.TorusGeometry(0.2, 0.03, 6, 16), BLACK, (g) => g.rotateX(-0.5));
    jets.push(V(-0.42, 0.08, -2.75), V(0.42, 0.08, -2.75));
  } else {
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
  }
  torso.position.copy(seat);
  for (const p of [hull, torso, man.head, bars]) p.bake(shadow);

  const flames = new THREE.Group(), cone = new THREE.ConeGeometry(0.2, 2.4, 12, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -1.2);
  for (const j of jets) { const f = new THREE.Mesh(cone, flameMat); f.position.copy(j); f.renderOrder = 3; flames.add(f); }
  const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16).scale(1.35, 1.3, size * 1.12).translate(0, 0.65, 0), shieldMat);
  shield.renderOrder = 4; shield.visible = false;
  body.add(flames); root.add(shield);

  let air = 0, glow = 0;
  return {
    root,
    update(k, dt, t) {
      root.position.set(k.x, k.y + 0.12, k.z);
      root.rotation.set(k.pitch, k.heading, k.roll);
      const e = k.trick ? k.trickT * k.trickT * (3 - 2 * k.trickT) * Math.PI * 2 : 0;
      pivot.rotation.set(k.trick === 1 ? -e : 0, k.trick === 2 ? e * k.trickDir : 0, 0);
      air += ((k.airborne ? 1 : 0) - air) * (1 - Math.exp(-dt * 6));
      glow += ((k.boost > 0 || k.turboOn ? 1 : 0) - glow) * (1 - Math.exp(-dt * 10));
      if (id === 'jetski') bars.rotation.y = -k.steer * 0.4; else bars.rotation.z = k.steer * 0.8;
      torso.rotation.set((id === 'hover' ? 0.12 : -0.04) - air * 0.1 + glow * 0.12, 0, k.steer * 0.2);
      torso.position.y = seat.y + (id === 'hover' ? 0 : air * 0.07);
      man.head.rotation.set(-0.1, -k.steer * 0.35, -k.steer * 0.18);
      flames.visible = glow > 0.02;
      for (const f of flames.children) f.scale.set(glow, glow, glow * (0.85 + 0.2 * Math.sin(t * 60 + f.position.x * 9)));
      shield.visible = k.shield > 0 && (k.shield > 1.5 || Math.sin(t * 25) > 0);
    },
    dispose() { root.removeFromParent(); root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); },
  };
}
