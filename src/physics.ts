// Pilotage arcade, commun à tous les véhicules (leurs réglages sont dans vehicles.ts). Aucun rendu ici : testable sans navigateur.
import type { Mode } from './maps.ts';
import { COLLIDERS, WORLD_RADIUS, groundHeight } from './terrain.ts';
import { RAMPS } from './track.ts';
import { VEHICLES, type Spec } from './vehicles.ts';
import { sampleWaves, sea, type WaveSample } from './waves.ts';

export interface Controls { steer: number; throttle: number; brake: number; drift: boolean; jump: boolean; turbo: boolean; item: boolean; up: number }

const TRICK_TIME = 0.68;
const STEP = 1 / 120;
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

export class Ski {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  heading = 0; yawRate = 0; pitch = 0; roll = 0;
  airborne = false; airTime = 0;
  surf = 0;        // 0..1 : intensité du surf
  boost = 0;       // secondes de boost restantes
  driftCharge = 0; // 0..1
  steer = 0;       // braquage lissé
  turbo = 0.3;     // jauge 0..1
  turboOn = false;
  draft = false;   // aspiration derrière un adversaire
  shield = 0;      // secondes de bouclier
  rage = 0;        // secondes de frénésie : invincible, et plus rapide
  speedScale = 1;  // niveau des adversaires
  trick: 0 | 1 | 2 = 0; // 1 : salto, 2 : vrille
  trickT = 0; trickDir = 1;
  mode: Mode = 'sea';
  fly = 0;         // secondes de jetpack restantes (mode mer)
  assist = NaN;    // altitude suggérée par le parcours
  wind = 0;        // 0..1 : le voilier est bien orienté
  private tricks = 0;
  tricked = 0; crashed = false;
  /** Évènements de la dernière mise à jour, consommés par les effets. */
  landed = 0; bumped = 0; boosted = false; lastAir = 0;
  readonly water: WaveSample = { h: 0, gx: 0, gz: 0, dt: 0 };
  private acc = 0;
  private jumpHeld = false;
  private safeX = 0; private safeZ = 0; private safeH = 0;

  spec: Spec;

  constructor(x = 0, z = 0, heading = 0, spec: Spec = VEHICLES[0].spec) {
    this.spec = spec;
    this.safeX = x; this.safeZ = z; this.safeH = heading;
    this.reset(0);
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }

  place(x: number, z: number, heading: number, t: number) { this.safeX = x; this.safeZ = z; this.safeH = heading; this.reset(t); }

  /** Choc violent (mine, figure ratée) : le bouclier l'absorbe. */
  hit(keep: number, up: number) {
    if (this.rage > 0) return;
    if (this.shield > 0) { this.shield = 0; return; }
    this.vx *= keep; this.vz *= keep; this.vy = Math.max(this.vy, up); this.boost = 0; this.crashed = true;
  }

  reset(t: number) {
    this.x = this.safeX; this.z = this.safeZ; this.heading = this.safeH;
    this.y = sampleWaves(this.x, this.z, t, this.water).h + this.spec.ride;
    if (this.mode !== 'sea') this.y = Number.isNaN(this.assist) ? (this.mode === 'air' ? 20 : -12) : this.assist;
    this.fly = this.rage = 0;
    this.vx = this.vy = this.vz = this.yawRate = this.pitch = this.roll = 0;
    this.airTime = this.surf = this.boost = this.driftCharge = 0;
    this.trick = 0; this.tricks = 0; this.turboOn = this.airborne = false;
  }

  /** Avance la simulation à pas fixe ; t est le temps des vagues à la fin de l'image. */
  update(dt: number, t: number, c: Controls) {
    this.landed = this.bumped = 0;
    this.boosted = this.crashed = false;
    this.tricked = 0;
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(t - this.acc, c);
    }
  }

  /** Vol et plongée : direction, altitude, et rien d'autre à gérer. */
  private glide(t: number, c: Controls) {
    const P = this.spec, dt = STEP, s = Math.sin(this.heading), co = Math.cos(this.heading), ease = (k: number) => 1 - Math.exp(-dt * k);
    const w = sampleWaves(this.x, this.z, t, this.water);
    let vf = this.vx * s + this.vz * co, vl = -this.vx * co + this.vz * s;
    this.steer += (c.steer - this.steer) * ease(8);
    this.boost = Math.max(0, this.boost - dt); this.shield = Math.max(0, this.shield - dt); this.fly = Math.max(0, this.fly - dt); this.rage = Math.max(0, this.rage - dt);
    if (this.rage > 0) this.boost = Math.max(this.boost, 0.2);
    this.turboOn = c.turbo && this.turbo > (this.turboOn ? 0 : 0.08) && vf > 3;
    this.turbo = this.turboOn ? Math.max(0, this.turbo - dt * 0.36) : Math.min(1, this.turbo + dt * (0.035 + Math.abs(this.steer) * 0.03 + (this.draft ? 0.12 : 0)));
    const fast = this.boost > 0 || this.turboOn, max = (P.maxSpeed + (this.draft ? 2 : 0) + (fast ? 9 * P.turbo : 0)) * this.speedScale;
    vf += c.throttle * (P.thrust + (fast ? 14 * P.turbo : 0)) * (1 - clamp(vf / max, 0, 1.6) ** 2) * dt;
    if (c.brake) vf -= (vf > 0.5 ? P.brake : P.reverse * clamp(1 + vf / 7, 0, 1)) * c.brake * dt;
    vf *= 1 - (c.throttle ? 0.05 : 0.3) * dt;
    vl *= Math.exp(-P.grip * 0.8 * dt);
    const k = clamp(Math.abs(vf) / P.maxSpeed, 0, 1);
    this.yawRate += (-this.steer * (P.turnSlow + (P.turnFast - P.turnSlow) * k) * 1.05 * clamp(Math.abs(vf) / 6, 0.4, 1) - this.yawRate) * ease(6);
    // Altitude : aux commandes, sinon retour doux vers la ligne du parcours
    const goal = c.up ? c.up * P.climb : Number.isNaN(this.assist) ? 0 : clamp((this.assist - this.y) * 1.2, -12, 12);
    this.vy += (goal - this.vy) * ease(4.5);
    this.vx = s * vf - co * vl; this.vz = co * vf + s * vl;
    this.heading += this.yawRate * dt;
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    const ground = groundHeight(this.x, this.z);
    if (this.mode === 'deep') {
      const top = sea.tide - 2;
      if (ground + 1.8 > top) this.collide(w.h);
      if (this.y < ground + 1.8) { this.y = ground + 1.8; this.vy = Math.max(this.vy, 0); }
      if (this.y > top) { this.y = top; this.vy = Math.min(this.vy, 0); }
    } else {
      const low = Math.max(ground + 2.5, w.h + 1.6);
      if (this.y < low) { this.y = low; this.vy = Math.max(this.vy, 3); }
      if (this.y > 75) { this.y = 75; this.vy = Math.min(this.vy, 0); }
    }
    this.collidePillars(20);
    this.bounds();
    this.pitch += (clamp(-this.vy / Math.max(vf, 14), -0.7, 0.7) * 0.9 - (fast ? 0.04 : 0) - this.pitch) * ease(6);
    this.roll += (this.steer * (0.2 + 0.55 * k) - this.roll) * ease(6);
    this.airborne = false; this.airTime = this.surf = this.driftCharge = 0; this.trick = 0; this.tricks = 0;
    this.jumpHeld = c.jump;
    if (this.mode === 'sea' && this.fly === 0) { this.airborne = true; this.vy = Math.max(this.vy, 0); }
  }

  private step(t: number, c: Controls) {
    if (this.mode !== 'sea' || this.fly > 0) { this.glide(t, c); return; }
    const P = this.spec, dt = STEP;
    const s = Math.sin(this.heading), co = Math.cos(this.heading);
    const w = sampleWaves(this.x, this.z, t, this.water);
    if (P.land) this.onBeach(w);
    this.onRamp(w);
    let vf = this.vx * s + this.vz * co;
    let vl = -this.vx * co + this.vz * s; // positif vers la droite
    const slopeF = w.gx * s + w.gz * co;
    const slopeR = -w.gx * co + w.gz * s;
    const surfaceV = w.dt + w.gx * this.vx + w.gz * this.vz;

    this.steer += (c.steer - this.steer) * (1 - Math.exp(-dt * 9));

    // --- Vertical : ressort de flottaison, jamais plus fort que la gravité vers le bas => vrais sauts
    const wasAir = this.airborne;
    const gap = this.y - w.h - P.ride;
    if (gap > 0.3) this.airborne = true;
    else if (gap <= 0.02) this.airborne = false;
    if (wasAir && !this.airborne) {
      const impact = surfaceV - this.vy;
      if (this.airTime > 0.18) { this.landed = Math.max(this.landed, impact); this.lastAir = this.airTime; }
      vf *= 1 - clamp((impact - 7) * 0.02, 0, 0.18);
      if (this.trick) { if (this.trickT >= 0.82) this.tricks++; else { this.hit(0.5, 3); vf *= 0.5; } }
      if (this.tricks) { this.tricked = this.tricks; this.turbo = Math.min(1, this.turbo + 0.3 * this.tricks); }
      this.trick = 0; this.tricks = 0;
      this.airTime = 0;
    }
    if (this.airborne) {
      this.airTime += dt;
      this.vy -= P.gravity * dt;
      if (c.jump && !this.jumpHeld && !this.trick) { this.trick = Math.abs(c.steer) > 0.3 ? 2 : 1; this.trickT = 0; this.trickDir = c.steer < 0 ? 1 : -1; }
      if (this.trick && (this.trickT += dt / TRICK_TIME) >= 1) { this.trick = 0; this.tricks++; }
    } else {
      this.vy += Math.max(-gap * P.buoyancy + (surfaceV - this.vy) * P.damping, -P.gravity) * dt;
      if (c.jump && !this.jumpHeld) { this.vy = Math.max(this.vy, surfaceV) + P.jump; this.airborne = true; this.y = Math.max(this.y, w.h + P.ride + 0.05); }
    }
    this.jumpHeld = c.jump;

    // --- Propulsion, surf et dérapage
    const water = this.airborne ? 0 : 1;
    const drifting = c.drift && water === 1 && vf > 9 && Math.abs(this.steer) > 0.25;
    if (drifting) this.driftCharge = Math.min(1, this.driftCharge + dt * 0.75);
    else if (this.driftCharge > 0 && !c.drift) {
      if (this.driftCharge > 0.4) { this.boost = 0.5 + this.driftCharge * 0.9; this.boosted = true; }
      this.driftCharge = 0;
    }
    const surfing = water === 1 && slopeF < -0.05 && vf > 10;
    this.surf += ((surfing ? clamp((-slopeF - 0.05) * 9, 0.25, 1) : 0) - this.surf) * (1 - Math.exp(-dt * (surfing ? 5 : 2)));
    this.boost = Math.max(0, this.boost - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.turboOn = c.turbo && this.turbo > (this.turboOn ? 0 : 0.08) && vf > 3;
    if (this.turboOn) this.turbo = Math.max(0, this.turbo - dt * 0.36);
    else this.turbo = Math.min(1, this.turbo + dt * (this.surf * 0.09 + (drifting ? 0.14 : 0) + (this.draft ? 0.12 : 0)));

    // Vent arrière ou de travers : le voilier accélère et recharge
    this.wind = P.sail ? clamp(0.75 + 0.6 * Math.cos(this.heading - 0.6), 0, 1) : 0;
    if (P.sail) this.turbo = Math.min(1, this.turbo + dt * this.wind * 0.05);
    const fast = this.boost > 0 || this.turboOn;
    const max = (P.maxSpeed + this.wind * 3.5 + this.surf * 5 + (this.draft ? 2 : 0) + (fast ? 9 * P.turbo : 0)) * this.speedScale;
    if (water) {
      const push = P.thrust + this.surf * 5 + (fast ? 14 * P.turbo : 0);
      vf += c.throttle * push * (1 - clamp(vf / max, 0, 1.6) ** 2) * dt;
      if (c.brake) vf -= (vf > 0.5 ? P.brake : P.reverse * clamp(1 + vf / 7, 0, 1)) * c.brake * dt;
      vf -= slopeF * P.gravity * 0.95 * P.slope * dt;                  // la pente des vagues pousse ou freine
      vf *= 1 - (c.throttle ? 0.05 : 0.42) * dt;
      const before = Math.abs(vl);
      vl *= Math.exp(-(drifting ? P.driftGrip : P.grip) * dt);
      vf += (before - Math.abs(vl)) * (drifting ? 0.62 : 0.45) * Math.sign(vf); // une partie de la glisse redevient vitesse
      vl -= slopeR * P.gravity * 0.25 * P.slope * dt;
    }

    // --- Direction
    const k = clamp(Math.abs(vf) / P.maxSpeed, 0, 1);
    const authority = clamp(Math.abs(vf) / 6, 0.35 * c.throttle, 1) * (vf < -0.5 ? -1 : 1);
    const turn = (P.turnSlow + (P.turnFast - P.turnSlow) * k) * (drifting ? 1.55 : 1) * (water ? 1 : 0.55);
    this.yawRate += (-this.steer * turn * authority - this.yawRate) * (1 - Math.exp(-dt * (water ? 7 : 3)));

    this.vx = s * vf - co * vl;
    this.vz = co * vf + s * vl;
    this.heading += this.yawRate * dt;
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;

    // --- Assiette (tangage négatif = nez levé)
    const climb = this.airborne ? clamp(this.vy / Math.max(vf, 12), -0.45, 0.4) * 0.8 : slopeF * (0.35 + 0.55 * P.slope);
    const pitch = -climb - (water ? 0.07 * c.throttle + 0.05 * k + (fast ? 0.08 : 0) : 0) + c.brake * 0.06;
    const roll = this.steer * (0.16 + 0.36 * k) * (drifting ? 1.3 : 1) - (water ? slopeR * 0.7 * P.slope : 0);
    this.pitch += (pitch - this.pitch) * (1 - Math.exp(-dt * (water ? 9 : 3)));
    this.roll += (roll - this.roll) * (1 - Math.exp(-dt * 7));

    this.collide(w.h);
  }

  /** L'Aqua-Car roule sur le sable. */
  private onBeach(w: WaveSample) {
    const h = groundHeight(this.x, this.z) + 0.25;
    if (h < w.h) return;
    w.h = h; w.dt = 0;
    w.gx = (groundHeight(this.x + 2, this.z) - groundHeight(this.x - 2, this.z)) / 4;
    w.gz = (groundHeight(this.x, this.z + 2) - groundHeight(this.x, this.z - 2)) / 4;
  }

  /** Un tremplin remplace localement la surface de l'eau. */
  private onRamp(w: WaveSample) {
    for (const r of RAMPS) {
      const dx = this.x - r.x, dz = this.z - r.z, u = (dx * r.tx + dz * r.tz) / r.len + 0.5;
      if (u < 0 || u > 1 || Math.abs(dx * r.tz - dz * r.tx) > r.half) continue;
      const h = w.h + u * r.height;
      if (h - this.y > 0.9) continue; // abordé par le côté : on passe dessous
      w.h = h; w.gx += (r.height / r.len) * r.tx; w.gz += (r.height / r.len) * r.tz;
    }
  }

  private pushOut(nx: number, nz: number, depth: number) {
    this.x += nx * depth; this.z += nz * depth;
    const into = this.vx * nx + this.vz * nz;
    if (into < 0) {
      this.vx -= nx * into * 1.35; this.vz -= nz * into * 1.35;
      this.bumped = Math.max(this.bumped, -into);
    }
  }

  private collide(waterH: number) {
    const ground = groundHeight(this.x, this.z), level = ground - sea.tide - (this.spec.land && this.mode === 'sea' ? 3.6 : 0);
    if (level > -0.7) {
      const e = 2;
      const gx = groundHeight(this.x + e, this.z) - groundHeight(this.x - e, this.z);
      const gz = groundHeight(this.x, this.z + e) - groundHeight(this.x, this.z - e);
      const l = Math.hypot(gx, gz) || 1;
      this.pushOut(-gx / l, -gz / l, Math.min((level + 0.7) * 0.5, 0.4));
      if (this.mode === 'sea' && this.y < ground + 0.1) { this.y = ground + 0.1; this.vy = Math.max(this.vy, 0); }
    } else if (level < -4 && this.speed > 8) {
      this.safeX = this.x; this.safeZ = this.z; this.safeH = this.heading;
    }
    this.collidePillars(waterH + 10);
    this.bounds();
  }

  private collidePillars(top: number) {
    if (this.y < top) for (const o of COLLIDERS) {
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz) || 1;
      if (d < o.r + 1) this.pushOut(dx / d, dz / d, o.r + 1 - d);
    }
  }

  /** Limite du monde : un courant ramène vers la baie. */
  private bounds() {
    const r = Math.hypot(this.x, this.z);
    if (r > WORLD_RADIUS) {
      const f = (r - WORLD_RADIUS) * 1.2 * STEP;
      this.vx -= (this.x / r) * f; this.vz -= (this.z / r) * f;
    }
  }
}
