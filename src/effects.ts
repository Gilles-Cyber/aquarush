// Embruns et traces d'écume émis par le jet-ski.
import * as THREE from 'three';
import type { Ski } from './physics.ts';
import type { WakeMap } from './water.ts';
import { sampleWaves } from './waves.ts';

interface Ripple { x: number; z: number; vx: number; vz: number; age: number; life: number; power: number }
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Spray {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private max = 1400;
  limit = 1400;
  private pos = new Float32Array(this.max * 3);
  private info = new Float32Array(this.max * 3); // taille, opacité, variante
  private vel = new Float32Array(this.max * 3);
  private life = new Float32Array(this.max);
  private span = new Float32Array(this.max).fill(1);
  private next = 0;
  private ripples: Ripple[] = [];
  private emitters = new Map<Ski, { carry: number; wake: number }>();
  private wave = { h: 0, gx: 0, gz: 0, dt: 0 };

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('info', new THREE.BufferAttribute(this.info, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 }, uMap: { value: Spray.sprite() } },
      vertexShader: `attribute vec3 info; varying vec3 vI; uniform float uScale;
        void main(){ vI = info; vec4 m = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*m;
          gl_PointSize = info.y > 0. ? min(info.x*uScale/-m.z, 160.) : 0.; vI.y *= smoothstep(1.0, 3.5, -m.z); }`,
      fragmentShader: `varying vec3 vI; uniform sampler2D uMap;
        void main(){ float a = vI.z*6.2832, c = cos(a), s = sin(a); vec2 p = mat2(c,-s,s,c)*(gl_PointCoord-.5)*.98+.5;
          float d = texture2D(uMap,p).r * vI.y; if (d < .01) discard;
          gl_FragColor = vec4(mix(vec3(.62,.82,.93), vec3(1.05), 1.-gl_PointCoord.y*.7), d);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** Grappe de gouttelettes dessinée une fois sur un canvas. */
  private static sprite(): THREE.Texture {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128);
    const blob = (px: number, py: number, r: number, a: number) => {
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    };
    blob(64, 64, 52, 0.4);
    for (let i = 0; i < 70; i++) {
      const a = rand(0, 6.283), d = Math.sqrt(Math.random()) * 52;
      blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rand(2, 9) * (1 - d / 80), rand(0.4, 1));
    }
    return new THREE.CanvasTexture(c);
  }

  gravity = -11; // positive sous l'eau : les bulles remontent
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number) {
    const i = this.next; this.next = (this.next + 1) % this.limit;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.info.set([size, alpha, Math.random()], i * 3);
    this.life[i] = this.span[i] = life;
  }

  private burst(ski: Ski, power: number) {
    const dry = ski.mode === 'sea' && ski.fly === 0;
    const n = Math.min(110, 25 + power * 7);
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.283), r = rand(0.4, 1.4), out = rand(1.5, 3 + power * 0.45);
      this.emit(ski.x + Math.sin(a) * r, dry ? ski.water.h + 0.1 : ski.y, ski.z + Math.cos(a) * r,
        Math.sin(a) * out + ski.vx * 0.55, rand(1.5, 3 + power * 0.6), Math.cos(a) * out + ski.vz * 0.55, rand(0.5, 1.3), rand(0.5, 1.1), rand(0.4, 0.8));
    }
    if (dry) for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283;
      this.ripples.push({ x: ski.x, z: ski.z, vx: Math.sin(a) * 5 + ski.vx * 0.2, vz: Math.cos(a) * 5 + ski.vz * 0.2, age: 0, life: 0.8, power: 0.9 });
    }
  }

  /** Embruns et sillage d'un véhicule ; `rate` allège les adversaires. */
  follow(ski: Ski, wakeMap: WakeMap, dt: number, rate: number) {
    let e = this.emitters.get(ski);
    if (!e) this.emitters.set(ski, (e = { carry: 0, wake: 0 }));
    const s = Math.sin(ski.heading), c = Math.cos(ski.heading), v = Math.abs(ski.forwardSpeed), k = Math.min(v / 33, 1.2);
    if (ski.landed > 2.5 && rate > 0.5) this.burst(ski, ski.landed);
    if (ski.bumped > 5 && rate > 0.5) this.burst(ski, ski.bumped * 0.5);

    if (ski.mode !== 'sea' || ski.fly > 0) {
      // Bulles sous l'eau ; fumée légère en vol, seulement pendant un boost
      const deep = ski.mode === 'deep', fast = ski.boost > 0 || ski.turboOn;
      e.carry += dt * rate * (deep ? 16 + 44 * k + (fast ? 70 : 0) : fast || ski.fly > 0 ? 45 : 0) * (this.limit / this.max);
      while (e.carry >= 1) {
        e.carry--;
        const b = ski.spec.radius * 1.2 + 0.5;
        this.emit(ski.x - s * b + rand(-0.5, 0.5), ski.y + rand(-0.1, 0.7), ski.z - c * b + rand(-0.5, 0.5), ski.vx * 0.25, rand(-0.5, 1), ski.vz * 0.25, deep ? rand(0.12, 0.42) : rand(0.5, 1), rand(0.6, 1.3), deep ? 0.7 : 0.35);
      }
      return;
    }
    if (!ski.airborne && v > 2) {
      // Gerbes latérales et jet arrière
      e.carry += dt * rate * (30 + 330 * k * k + (ski.driftCharge > 0 ? 170 : 0)) * (this.limit / this.max);
      while (e.carry >= 1) {
        e.carry--;
        const back = Math.random() < 0.36, f = Math.random() * dt; // réparti sur le trajet de l'image
        const px = ski.x - ski.vx * f, pz = ski.z - ski.vz * f;
        if (back) {
          const x = rand(-0.2, 0.2);
          this.emit(px - s * 1.7 - c * x, ski.y + 0.05, pz - c * 1.7 + s * x, ski.vx * 0.35 + rand(-1, 1), rand(2, 3.5 + 4.5 * k), ski.vz * 0.35 + rand(-1, 1), rand(0.45, 1.15), rand(0.45, 0.95), rand(0.3, 0.65));
        } else {
          // side +1 = droite ; l'extérieur du virage projette davantage
          const side = Math.random() < 0.5 - ski.steer * 0.32 ? 1 : -1;
          const z = rand(-1.1, 0.9), out = rand(1.5, 3 + 4 * k) * (1 + Math.abs(ski.steer) * 0.7);
          this.emit(px + s * z - c * side * 0.55, ski.y + 0.02, pz + c * z + s * side * 0.55,
            ski.vx * 0.5 - c * side * out, rand(0.8, 1.6 + 3.4 * k), ski.vz * 0.5 + s * side * out, rand(0.3, 0.95), rand(0.35, 0.8), rand(0.3, 0.75));
        }
      }
      // Sillage : rides en V qui s'écartent
      e.wake += v * dt;
      if (e.wake > (rate > 0.5 ? 1.5 : 3)) {
        e.wake = 0;
        for (const side of [-1, 1]) this.ripples.push({
          x: ski.x - s * 0.6 - c * side * 0.6, z: ski.z - c * 0.6 + s * side * 0.6,
          vx: -c * side * (1.8 + 2.4 * k), vz: s * side * (1.8 + 2.4 * k), age: 0, life: 2.1, power: 0.45 + 0.4 * k,
        });
      }
      for (let i = 0; i < 4; i++) { // trace centrale continue
        const f = (i / 4) * dt;
        wakeMap.stamp(ski.x - s * 1.5 - ski.vx * f, ski.z - c * 1.5 - ski.vz * f, 0.85 + 0.5 * k, 0.4 + 0.5 * k, -0.35 * k + 0.1);
      }
    }

  }

  forget() { this.emitters.clear(); this.ripples = []; }

  simulate(wakeMap: WakeMap, dt: number, t: number) {
    this.ripples = this.ripples.filter((r) => (r.age += dt) < r.life);
    for (const r of this.ripples) {
      const q = 1 - r.age / r.life;
      r.x += r.vx * dt; r.z += r.vz * dt;
      wakeMap.stamp(r.x, r.z, 0.75 + r.age * 0.45, r.power * q * 0.5, r.power * q);
    }

    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3, drag = 1 - 1.1 * dt;
      this.life[i] -= dt;
      this.vel[j] *= drag; this.vel[j + 2] *= drag; this.vel[j + 1] += this.gravity * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.info[j] += dt * 1.1;
      this.info[j + 1] *= 1 - dt * (1.1 / this.span[i]);
      if (this.life[i] < 0.12) this.info[j + 1] *= 1 - Math.min(1, dt * 12);
      if (this.life[i] <= 0) { this.info[j + 1] = 0; continue; }
      if (this.gravity < -5 && this.vel[j + 1] < 0 && (i & 3) === 0 && this.pos[j + 1] < 3.5) { // un quart des gouttes marque l'eau
        if (this.pos[j + 1] < sampleWaves(this.pos[j], this.pos[j + 2], t, this.wave).h) {
          wakeMap.stamp(this.pos[j], this.pos[j + 2], 0.45, 0.32, 0);
          this.life[i] = this.info[j + 1] = 0;
        }
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.info.needsUpdate = true;
  }
}
