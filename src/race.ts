// Déroulement d'une course : départ, checkpoints, classement, adversaires, bonus. Sans rendu.
import { Ski, type Controls } from './physics.ts';
import { GATES, GATE_HALF, LAPS, TRACK, TRACK_LENGTH, at, headingOf, makePickups, type Pickup } from './track.ts';
import { sea } from './waves.ts';
import type { Spec } from './vehicles.ts';

export type Item = 'shield' | 'super';
interface Brain { skill: number; lane: number; wander: number; phase: number; stuck: number; idx: number; useIn: number; tricky: number }
export interface Racer {
  ski: Ski; name: string; brain: Brain; human: boolean;
  passed: number;   // checkpoints franchis depuis le départ
  finish: number | null; item: Item | null; coins: number; tricks: number;
  missed: number;   // secondes depuis un checkpoint manqué (0 : aucun)
  px: number; pz: number; progress: number; itemHeld: boolean;
}
export type RaceEvent = { type: 'count'; n: number } | { type: 'gate' | 'lap' | 'missed' | 'coin' | 'box' | 'mine' | 'ring' | 'use' | 'tide' | 'finish' | 'respawn' };

const NAMES = ['Kaya', 'Orso', 'Mina', 'Tahiti Joe', 'Vega'];
/** Niveau des adversaires par difficulté : [plus lent, plus rapide]. */
const SKILL = [[0.74, 0.86], [0.875, 0.965], [0.94, 1.03]];
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const TIDE = 1.25;

export class Race {
  racers: Racer[] = [];
  pickups: Pickup[] = makePickups();
  events: RaceEvent[] = [];
  phase: 'count' | 'race' | 'free' = 'count';
  time = 0;
  private count = 3.6;
  private controls: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false };

  constructor(playerSpec: Spec, rivalSpec: Spec, difficulty: number, now: number, free = false) {
    sea.tide = 0;
    if (free) this.phase = 'free';
    const n = free ? 1 : 6, [lo, hi] = SKILL[difficulty];
    for (let i = 0; i < n; i++) {
      const human = i === n - 1; // le joueur part en dernière position
      const p = at(-10 - Math.floor(i / 2) * 9 - (i % 2) * 4, i % 2 ? 5 : -5);
      const ski = new Ski(p.x, p.z, headingOf(p), human ? playerSpec : rivalSpec);
      ski.reset(now);
      this.racers.push({
        ski, human, name: human ? 'Toi' : NAMES[i], passed: 0, finish: null, item: null, coins: 0, tricks: 0, missed: 0, px: p.x, pz: p.z, progress: 0, itemHeld: false,
        brain: { skill: hi - ((hi - lo) * i) / 4, lane: [-3, 3, 0, -5, 5, 0][i], wander: 1 + i * 0.5, phase: i * 2.1, stuck: 0, idx: -1, useIn: 2, tricky: 0 },
      });
    }
    this.racers.forEach((r) => this.track(r));
  }

  get player() { return this.racers[this.racers.length - 1]; }
  /** Classement : arrivés d'abord, puis distance parcourue. */
  get order() { return [...this.racers].sort((a, b) => (a.finish ?? 1e9) - (b.finish ?? 1e9) || b.progress - a.progress); }
  place(r: Racer) { return this.order.indexOf(r) + 1; }
  lap(r: Racer) { return clamp(Math.floor((r.passed - 1) / GATES.length) + 1, 1, LAPS); }
  nextGate(r: Racer) { return GATES[r.passed % GATES.length]; }

  update(dt: number, now: number, input: Controls) {
    const idle = this.phase === 'count';
    if (idle) {
      const before = Math.ceil(this.count);
      this.count -= dt;
      const n = Math.ceil(this.count);
      if (n < before && n <= 3) this.events.push({ type: 'count', n: Math.max(n, 0) });
      if (this.count <= 0) this.phase = 'race';
    } else {
      this.time += dt;
      const target = this.phase === 'race' && this.racers.some((r) => this.lap(r) >= 2) ? TIDE : 0;
      if (target && sea.tide === 0) this.events.push({ type: 'tide' });
      sea.tide = clamp(target, sea.tide - dt * 0.2, sea.tide + dt * 0.1);
    }

    for (const p of this.pickups) p.off = Math.max(0, p.off - dt);
    for (const r of this.racers) {
      const auto = !r.human || r.finish !== null;
      const c = auto ? this.drive(r, dt) : { ...input };
      if (idle) { c.throttle = c.brake = 0; c.steer = 0; c.jump = c.turbo = c.item = c.drift = false; }
      r.px = r.ski.x; r.pz = r.ski.z;
      r.ski.update(dt, now, c);
      r.tricks += r.ski.tricked;
      if (c.item && !r.itemHeld) this.useItem(r);
      r.itemHeld = c.item;
      if (idle) continue;
      if (this.phase === 'race') this.track(r, now, dt);
      this.collect(r);
    }
    this.contacts();
  }

  private track(r: Racer, now = 0, dt = 0) {
    const g = this.nextGate(r), k = r.ski;
    const a = (r.px - g.x) * g.tx + (r.pz - g.z) * g.tz, b = (k.x - g.x) * g.tx + (k.z - g.z) * g.tz;
    const lat = Math.abs((k.x - g.x) * g.tz - (k.z - g.z) * g.tx);
    if (a < 0 && b >= 0 && r.finish === null) {
      if (lat < GATE_HALF) {
        r.passed++; r.missed = 0;
        const lap = r.passed > 1 && (r.passed - 1) % GATES.length === 0;
        if (r.passed === LAPS * GATES.length + 1) { r.finish = this.time; if (r.human) this.events.push({ type: 'finish' }); }
        else if (r.human && r.passed > 1) this.events.push({ type: lap ? 'lap' : 'gate' });
      } else if (lat < 90 && !r.missed) { r.missed = 0.01; if (r.human) this.events.push({ type: 'missed' }); }
    }
    if (r.missed && (r.missed += dt) > (r.human ? 6 : 1)) this.respawn(r, now);
    const n = this.nextGate(r);
    r.progress = Math.floor(r.passed / GATES.length) * TRACK_LENGTH + n.s - Math.hypot(k.x - n.x, k.z - n.z);
  }

  /** Replace au dernier checkpoint franchi, lancé dans le bon sens. */
  respawn(r: Racer, now: number) {
    const last = r.passed ? GATES[(r.passed - 1) % GATES.length] : at(-12), h = headingOf(last);
    r.ski.place(last.x + last.tx * 2, last.z + last.tz * 2, h, now);
    r.ski.vx = last.tx * 12; r.ski.vz = last.tz * 12;
    r.px = r.ski.x; r.pz = r.ski.z; r.missed = 0; r.brain.idx = -1; r.brain.stuck = 0;
    if (r.human) this.events.push({ type: 'respawn' });
  }

  /** Pilote automatique : vise un point devant lui sur sa propre ligne. */
  private drive(r: Racer, dt: number): Controls {
    const k = r.ski, b = r.brain, c = this.controls, n = TRACK.length;
    let best = 1e9, idx = b.idx < 0 ? 0 : b.idx;
    const from = b.idx < 0 ? 0 : b.idx - 6, to = b.idx < 0 ? n : b.idx + 14;
    for (let i = from; i < to; i++) {
      const p = TRACK[(i + n) % n], d = (p.x - k.x) ** 2 + (p.z - k.z) ** 2;
      if (d < best) { best = d; idx = (i + n) % n; }
    }
    b.idx = best > 60 ** 2 ? -1 : idx;
    const s = TRACK[idx].s, v = k.speed;
    let lane = b.lane + Math.sin(this.time * 0.35 + b.phase) * b.wander;
    for (const m of this.pickups) { // écarte sa ligne des mines
      if (m.type !== 'mine' || m.off) continue;
      const f = (m.x - k.x) * TRACK[idx].tx + (m.z - k.z) * TRACK[idx].tz;
      if (f < 0 || f > 45) continue;
      const p = at(s + f), ml = -(m.x - p.x) * p.tz + (m.z - p.z) * p.tx;
      if (Math.abs(ml - lane) < 4) lane = ml + (ml > 0 ? -5 : 5);
    }
    const aim = at(s + 9 + v * 0.62, lane);
    const err = wrap(Math.atan2(aim.x - k.x, aim.z - k.z) - k.heading);
    c.steer = clamp(-err * 2.6, -1, 1);
    c.throttle = 1;
    c.brake = Math.abs(err) > 1.1 && v > 14 ? 1 : 0;
    c.drift = Math.abs(err) > 0.5 && v > 16;
    c.turbo = Math.abs(err) < 0.2 && (k.turboOn || k.turbo > 0.75);
    if (!k.airborne) b.tricky = Math.random();
    c.jump = k.airborne && k.vy > 5.5 && k.airTime > 0.08 && b.tricky < 0.6;
    b.useIn -= dt;
    c.item = r.item !== null && b.useIn < 0;
    // Rattrapage léger et plafonné
    const gap = r.human ? 0 : this.player.finish === null ? this.player.progress - r.progress : 0;
    k.speedScale = r.human ? 0.85 : b.skill * (1 + clamp(gap / 160, -1, 1) * 0.045);
    b.stuck = this.phase === 'race' && v < 4 ? b.stuck + dt : 0;
    if (b.stuck > 3 && r.finish === null) r.missed = 9;
    return c;
  }

  private collect(r: Racer) {
    const k = r.ski, say = (type: 'coin' | 'box' | 'mine' | 'ring') => { if (r.human) this.events.push({ type }); };
    for (const p of this.pickups) {
      if (p.off || Math.abs(p.x - k.x) > 5 || Math.abs(p.z - k.z) > 5) continue;
      const d = Math.hypot(p.x - k.x, p.z - k.z), high = k.y - k.water.h;
      if (p.type === 'coin') { if (r.human && d < 2.8 && high < 4) { p.off = 12; r.coins++; say('coin'); } }
      else if (p.type === 'box') { if (d < 2.9 && high < 4) { p.off = 5; if (!r.item) { r.item = Math.random() < 0.5 ? 'shield' : 'super'; r.brain.useIn = 1 + Math.random() * 4; } say('box'); } }
      else if (p.type === 'mine') { if (d < 2.3 && high < 1.6) { p.off = 10; k.hit(0.35, 6); say('mine'); } }
      else if (d < 3.6 && high < 5 && k.boost < 0.9) { k.boost = 1.3; say('ring'); }
    }
  }

  private useItem(r: Racer) {
    if (!r.item) return;
    if (r.item === 'shield') r.ski.shield = 7;
    else { r.ski.turbo = Math.min(1, r.ski.turbo + 0.5); r.ski.boost = 2.2; }
    r.item = null;
    if (r.human) this.events.push({ type: 'use' });
  }

  /** Chocs entre véhicules et aspiration. */
  private contacts() {
    for (const r of this.racers) r.ski.draft = false;
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < this.racers.length; j++) {
      const a = this.racers[i].ski, b = this.racers[j].ski, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01;
      if (d > 20) continue;
      const min = a.spec.radius + b.spec.radius;
      if (d < min && Math.abs(a.y - b.y) < 1.4) {
        const nx = dx / d, nz = dz / d, wa = b.spec.mass / (a.spec.mass + b.spec.mass), push = min - d;
        a.x -= nx * push * wa; a.z -= nz * push * wa; b.x += nx * push * (1 - wa); b.z += nz * push * (1 - wa);
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const f = rel * 1.2;
          a.vx += nx * f * wa; a.vz += nz * f * wa; b.vx -= nx * f * (1 - wa); b.vz -= nz * f * (1 - wa);
          a.bumped = Math.max(a.bumped, -rel); b.bumped = Math.max(b.bumped, -rel);
        }
      }
      for (const [p, q, sx, sz] of [[a, b, dx, dz], [b, a, -dx, -dz]] as const) {
        const s = Math.sin(p.heading), c = Math.cos(p.heading), f = sx * s + sz * c;
        if (f > 3.5 && Math.abs(-sx * c + sz * s) < 2.6 && q.speed > 15) p.draft = true;
      }
    }
  }
}
