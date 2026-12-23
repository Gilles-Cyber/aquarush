// Garage : salle d'exposition, plateau lumineux tournant et vignettes des véhicules.
import * as THREE from 'three';
import { createVehicleModel, type VehicleModel } from './models.ts';
import { Ski } from './physics.ts';
import { join } from './places.ts';
import type { VehicleId } from './vehicles.ts';

/** Teinte secondaire assortie : noir sur vert et jaune, blanc sur orange et rouge. */
export const accentFor = (c: number) => (c === 0xff5a00 || c === 0xe0182d ? 0xf4f6f8 : c === 0x6fc400 || c === 0xffc400 ? 0x1b2028 : 0xffb01e);
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// --- Vignettes : dessinées une à une par le moteur 3D, puis recopiées dans les cartes
const W = 264, H = 156;
const done = new Map<string, HTMLCanvasElement>(), waiting = new Map<string, { id: VehicleId; color: number; to: HTMLCanvasElement[] }>();
export function picture(id: VehicleId, color: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), key = `${id}-${color}`, ready = done.get(key);
  c.width = W; c.height = H; c.setAttribute('aria-hidden', 'true');
  if (ready) c.getContext('2d')!.drawImage(ready, 0, 0);
  else { const w = waiting.get(key) ?? { id, color, to: [] }; w.to.push(c); waiting.set(key, w); }
  return c;
}

function screenArt(kind: number) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 288; const g = c.getContext('2d')!;
  const f = g.createLinearGradient(0, 0, 512, 288); f.addColorStop(0, '#06254d'); f.addColorStop(1, '#0a4c8f'); g.fillStyle = f; g.fillRect(0, 0, 512, 288);
  g.strokeStyle = '#1f6fb8'; g.lineWidth = 1; for (let i = 0; i < 512; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 288); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (kind === 0) {
    g.font = 'italic 900 104px "Arial Black", Impact, sans-serif'; g.lineJoin = 'round'; g.lineWidth = 20; g.strokeStyle = '#04122a';
    g.strokeText('AQUA', 226, 96); g.fillStyle = '#6fdcff'; g.fillText('AQUA', 226, 96); g.strokeText('RUSH', 286, 192); g.fillStyle = '#ff9a1e'; g.fillText('RUSH', 286, 192);
  } else if (kind === 1) {
    g.lineWidth = 6; ['#7fe4ff', '#ffd23c'].forEach((s, k) => { g.strokeStyle = s; g.beginPath(); for (let x = 30; x < 482; x += 6) g.lineTo(x, 150 + k * 20 + Math.sin(x * 0.03 + k * 2) * (60 - k * 24) * Math.sin(x * 0.0066)); g.stroke(); });
    g.fillStyle = '#d5f3ff'; g.font = '700 26px Arial'; g.fillText('PUISSANCE', 120, 40);
  } else {
    g.strokeStyle = '#7fe4ff'; g.lineWidth = 5; g.beginPath(); g.arc(256, 144, 92, 0, 7); g.moveTo(330, 144); g.arc(256, 144, 74, 0, 7); g.stroke();
    g.fillStyle = '#ffd23c'; g.beginPath(); g.moveTo(276, 66); g.lineTo(212, 156); g.lineTo(250, 156); g.lineTo(234, 222); g.lineTo(304, 128); g.lineTo(264, 128); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Showroom {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(33, 1, 0.1, 80);
  private table = new THREE.Group();
  private studio = new THREE.Scene();
  private ring: THREE.MeshBasicMaterial;
  private model: VehicleModel | null = null;
  private ski = new Ski();
  private lift = 0;
  /** Rotation ajoutée à la main, en glissant sur l'écran. */
  spin = 0; angle = 0.6;

  constructor(pmrem: THREE.PMREMGenerator) {
    const s = this.scene, glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
    s.background = new THREE.Color(0x05080f); s.fog = new THREE.Fog(0x070c16, 14, 34);
    // Salle : sol laqué, murs à panneaux, plafond
    const wall: [THREE.BufferGeometry, number][] = [[box(34, 12, 0.4, 0, 6, -10), 0x1a2233], [box(0.4, 12, 30, -14, 6, 2), 0x161d2c], [box(0.4, 12, 30, 14, 6, 2), 0x161d2c], [box(34, 0.4, 30, 0, 9.4, 2), 0x0d121d]];
    for (let x = -13; x <= 13; x += 3.25) wall.push([box(0.3, 9.4, 0.5, x, 4.7, -9.7), 0x2a3550], [box(2.6, 0.08, 0.3, x + 1.6, 3.1, -9.7), 0x2a3550]);
    for (let z = -8; z <= 12; z += 4) for (const x of [-13.7, 13.7]) wall.push([box(0.5, 9.4, 0.3, x, 4.7, z), 0x2a3550]);
    wall.push([box(4.4, 1.1, 1.3, -10, 0.55, -8.4), 0x222c42], [box(4.5, 0.1, 1.4, -10, 1.14, -8.4), 0x3b4a6b], [box(3, 2.2, 1, 9.6, 1.1, -8.6), 0xb3261e], [box(3.1, 0.08, 1.05, 9.6, 2.24, -8.6), 0x20262e]);
    for (let i = 0; i < 4; i++) wall.push([box(2.7, 0.05, 0.05, 9.6, 0.45 + i * 0.5, -8.08), 0xe9eef2]);
    s.add(new THREE.Mesh(join(wall), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 })));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 34).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x141b29, roughness: 0.2, metalness: 0.6 })); floor.receiveShadow = true; s.add(floor);
    // Écrans et rampes lumineuses
    [[0, -4.6, 5.2, 4.4], [1, 2.6, 5.4, 3.2], [2, 7.6, 5.2, 3], [1, -10.2, 5.3, 3]].forEach(([k, x, y, w]) => {
      const h = w * 0.5625, m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: screenArt(k) })); m.position.set(x, y, -9.2);
      const rim = new THREE.Mesh(box(w + 0.16, h + 0.16, 0.1), glow(0.1, 0.55, 1.1)); rim.position.set(x, y, -9.28); s.add(m, rim);
    });
    const strips = glow(0.5, 1.1, 2), cool = [box(26, 0.07, 0.1, 0, 0.35, -9.45), box(26, 0.07, 0.1, 0, 8.6, -9.45), box(0.1, 0.07, 24, -13.5, 8.6, 2), box(0.1, 0.07, 24, 13.5, 8.6, 2), box(0.1, 0.07, 24, -13.5, 0.35, 2), box(0.1, 0.07, 24, 13.5, 0.35, 2)];
    for (const g of cool) s.add(new THREE.Mesh(g, strips));
    const lamps = glow(2.6, 2.7, 3); for (const x of [-4.5, 0, 4.5]) s.add(new THREE.Mesh(box(1.1, 0.1, 9, x, 9.1, 1), lamps));
    // Plantes
    const leaves: [THREE.BufferGeometry, number][] = [];
    for (let i = 0; i < 13; i++) { const g = new THREE.PlaneGeometry(0.5, 2.6, 1, 6).translate(0, 1.3, 0), p = g.attributes.position; for (let j = 0; j < p.count; j++) { const t = p.getY(j) / 2.6; p.setXYZ(j, p.getX(j) * Math.sin(Math.min(1, t + 0.15) * Math.PI) * 1.1, p.getY(j) * (1 - t * 0.35), t * t * 1.5); } leaves.push([g.rotateY(i * 2.4).translate(0, 1, 0), i % 2 ? 0x2f7a3a : 0x3f9a48]); }
    const plant = join([...leaves, [new THREE.CylinderGeometry(0.62, 0.44, 1.1, 16).translate(0, 0.55, 0), 0xcfd6db]]), pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    for (const [x, z, k] of [[-7.6, -7.6, 1.15], [5.2, -8.2, 1], [-8.4, 1.6, 1.35], [11.6, -5, 1.2]]) { const m = new THREE.Mesh(plant, pm); m.position.set(x, 0, z); m.scale.setScalar(k); s.add(m); }
    // Plateau
    this.ring = glow(0.03, 0.5, 1.9);
    s.add(new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.75, 0.34, 72).translate(0, 0.17, 0), new THREE.MeshStandardMaterial({ color: 0x1b2438, roughness: 0.3, metalness: 0.7 })));
    const top = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 0.04, 72).translate(0, 0.36, 0), new THREE.MeshStandardMaterial({ color: 0x0f1626, roughness: 0.16, metalness: 0.75 })); top.receiveShadow = true; s.add(top);
    s.add(new THREE.Mesh(new THREE.TorusGeometry(4.36, 0.07, 10, 96).rotateX(Math.PI / 2).translate(0, 0.37, 0), this.ring), new THREE.Mesh(new THREE.TorusGeometry(4.95, 0.05, 8, 96).rotateX(Math.PI / 2).translate(0, 0.05, 0), this.ring), new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.025, 6, 80).rotateX(Math.PI / 2).translate(0, 0.39, 0), this.ring));
    const halo = new THREE.Mesh(new THREE.CylinderGeometry(4.95, 5.5, 1.3, 72, 1, true).translate(0, 0.65, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying float vY; void main(){ gl_FragColor = vec4(vec3(.02,.3,1.)*pow(1.-vY,2.6)*.7,1.); }' }));
    halo.renderOrder = 3; s.add(halo, this.table);
    // Éclairage de présentation
    const key = new THREE.SpotLight(0xffffff, 420, 30, 0.62, 0.7), rim = new THREE.PointLight(0x2f8bff, 130, 22), warm = new THREE.PointLight(0xffb070, 70, 22);
    key.position.set(4, 8.6, 6); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0008; rim.position.set(-7, 3.4, -4.5); warm.position.set(7, 3, 4.5);
    s.add(key, key.target, rim, warm, new THREE.HemisphereLight(0xa9c8ff, 0x1a2438, 1.7));
    s.environment = pmrem.fromScene(s, 0.03).texture; s.environmentIntensity = 1.1;

    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d')!, f = x.createRadialGradient(32, 30, 4, 32, 34, 46); f.addColorStop(0, '#2f78bb'); f.addColorStop(1, '#0a1d3a'); x.fillStyle = f; x.fillRect(0, 0, 64, 64);
    const back = new THREE.CanvasTexture(c); back.colorSpace = THREE.SRGBColorSpace;
    const k2 = new THREE.DirectionalLight(0xffffff, 3.2), r2 = new THREE.DirectionalLight(0x4fa8ff, 2.4); k2.position.set(3, 5, 5); r2.position.set(-5, 2, -4);
    this.studio.background = back; this.studio.environment = s.environment; this.studio.add(k2, r2, new THREE.HemisphereLight(0xcfe4ff, 0x20304a, 1.5));
  }

  /** Met un modèle à l'échelle du plateau, posé à `y`. */
  private fit(m: VehicleModel, holder: THREE.Object3D, length: number, height: number, y: number) {
    this.ski.y = 0; m.update(this.ski, 0.016, 1);
    m.root.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).blending === THREE.AdditiveBlending) o.layers.set(1); }); // flammes et bouclier hors cadre
    const b = new THREE.Box3(), v = new THREE.Box3(); m.root.updateMatrixWorld(true);
    m.root.traverse((o) => { if (o instanceof THREE.Mesh && o.layers.mask === 1 && o.parent!.visible) b.union(v.setFromObject(o)); });
    const size = b.getSize(new THREE.Vector3()), mid = b.getCenter(new THREE.Vector3()), k = Math.min(length / Math.max(size.x, size.z), height / size.y);
    holder.scale.setScalar(k); m.root.userData.off = mid; holder.position.y = y - b.min.y * k;
    return size.y * k;
  }

  show(id: VehicleId, color: number) {
    this.hide();
    const m = createVehicleModel(id, color, accentFor(color), true);
    this.table.position.set(0, 0, 0); this.table.rotation.y = 0; this.table.scale.setScalar(1); this.table.add(m.root);
    this.lift = this.fit(m, this.table, 6.3, 4.4, 0.46); this.model = m; this.baseY = this.table.position.y;
  }
  private baseY = 0;
  hide() { this.model?.dispose(); this.model = null; }

  render(renderer: THREE.WebGLRenderer, dt: number, t: number, w: number, h: number, calm: boolean) {
    const m = this.model; if (!m) return;
    this.angle += dt * (calm ? 0 : 0.55) + this.spin; this.spin *= Math.exp(-dt * 5);
    m.update(this.ski, dt, t);
    this.table.rotation.y = this.angle; this.table.position.y = this.baseY + (calm ? 0 : Math.sin(t * 1.3) * 0.05);
    this.ring.color.setRGB(0.03, 0.5, 1.9).multiplyScalar(0.9 + 0.12 * Math.sin(t * 2));
    // Le panneau occupe la droite, les vignettes le bas : le plateau reste au centre de l'espace libre
    const c = this.camera, a = w / h, wide = Math.max(1, 1.62 / a);
    c.aspect = a; c.position.set(-1.6, 3.7, 16.6 * wide); c.lookAt(0, Math.max(1.3, this.lift * 0.45), 0);
    c.setViewOffset(w, h, w * 0.15, h * 0.085, w, h);
    renderer.render(this.scene, c);
  }

  /** Fabrique au plus une vignette par image. */
  develop(renderer: THREE.WebGLRenderer) {
    const next = waiting.entries().next().value; if (!next) return;
    const [key, { id, color, to }] = next, pr = renderer.getPixelRatio(), el = renderer.domElement;
    if (el.width < W || el.height < H) return;
    waiting.delete(key);
    const m = createVehicleModel(id, color, accentFor(color), false), g = new THREE.Group(); g.add(m.root); this.studio.add(g);
    const high = this.fit(m, g, 5, 3.1, 0); g.rotation.y = 0.75;
    const c = new THREE.PerspectiveCamera(26, W / H, 0.1, 60); c.position.set(0, high * 0.5 + 1.9, 10.2); c.lookAt(0, high * 0.5, 0);
    renderer.setViewport(0, 0, W / pr, H / pr); renderer.setScissor(0, 0, W / pr, H / pr); renderer.setScissorTest(true);
    const exposure = renderer.toneMappingExposure; renderer.toneMappingExposure = 1.05;
    renderer.render(this.studio, c);
    renderer.toneMappingExposure = exposure;
    const out = document.createElement('canvas'); out.width = W; out.height = H; out.getContext('2d')!.drawImage(el, 0, el.height - H, W, H, 0, 0, W, H);
    done.set(key, out); for (const t of to) t.getContext('2d')!.drawImage(out, 0, 0);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, el.width / pr, el.height / pr);
    this.studio.remove(g); m.dispose();
  }
}
