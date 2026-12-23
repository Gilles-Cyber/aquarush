// Déroulement d'une course : départ, checkpoints, classement, adversaires, bonus. Sans rendu.
import { Ski, type Controls } from './physics.ts';
import type { Mode } from './maps.ts';
import { MAP, groundHeight } from './terrain.ts';
import { GATES, GATE_HALF, LAPS, SCHOOL, TRACK, TRACK_LENGTH, at, headingOf, makePickups, makePrey, zoneWeights, type Item, type Pickup, type Prey, type Sample } from './track.ts';
import { sea } from './waves.ts';
import type { Spec } from './vehicles.ts';

interface Brain { skill: number; lane: number; wander: number; phase: number; stuck: number; idx: number; useIn: number; tricky: number }
export interface Racer {
  ski: Ski; name: string; brain: Brain; human: boolean;
  passed: number;   // checkpoints franchis depuis le départ
  finish: number | null; item: Item | null; coins: number; tricks: number;
  missed: number;   // secondes depuis un checkpoint manqué (0 : aucun)
  px: number; pz: number; progress: number; itemHeld: boolean;
  wrong: number;    // secondes passées à contresens ou hors circuit
  idx: number;      // échantillon du circuit le plus proche
}
export interface Missile { x: number; y: number; z: number; vx: number; vy: number; vz: number; owner: Racer; target: Racer | null; life: number }
/** Requin géant des abysses : il se rapproche par le côté, `gap` mètres le séparent du joueur. */
export interface Hunter { x: number; y: number; z: number; heading: number; gap: number; side: number; leaving: number }
export type RaceEvent = { type: 'zone'; n: number } | { type: 'bite'; x: number; y: number; z: number } | { type: 'feast' | 'frenzy' | 'hunt' | 'bitten' | 'scared' | 'escaped' } | { type: 'count'; n: number } | { type: 'gate' | 'lap' | 'missed' | 'wrong' | 'coin' | 'box' | 'mine' | 'pad' | 'tide' | 'finish' | 'respawn' | 'fire' | 'warn' | 'touch' | 'jetpack' | 'speed' | 'shield' } | { type: 'boom'; x: number; y: number; z: number };

const NAMES = ['Kaya', 'Orso', 'Mina', 'Tahiti Joe', 'Vega'];
/** Niveau des adversaires par difficulté : [plus lent, plus rapide]. */
const SKILL = [[0.74, 0.86], [0.875, 0.965], [0.94, 1.03]];
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const TIDE = 1.25;

export class Race {
  racers: Racer[] = [];
  pickups: Pickup[] = makePickups();
  missiles: Missile[] = [];
  events: RaceEvent[] = [];
  prey: Prey[] = makePrey();
  hunger = 0;       // jauge de frénésie, 0 à 1
  hunter: Hunter | null = null;
  zone = 0;         // zone sous-marine du joueur
  private hunted = 0;
  readonly mode: Mode;
  phase: 'count' | 'race' | 'free' = 'count';
  time = 0;
  private count = 3.6;
  private controls: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false, up: 0 };

  constructor(playerSpec: Spec, rivals: Spec[], difficulty: number, now: number, mode: Mode = 'sea', free = false) {
    this.mode = mode;
    sea.tide = 0;
    if (free) this.phase = 'free';
    const n = free ? 1 : 6, [lo, hi] = SKILL[difficulty];
    for (let i = 0; i < n; i++) {
      const human = i === n - 1; // le joueur part en dernière position
      const p = at(-10 - Math.floor(i / 2) * 9 - (i % 2) * 4, i % 2 ? 5 : -5);
      const ski = new Ski(p.x, p.z, headingOf(p), human ? playerSpec : { ...rivals[i % rivals.length], maxSpeed: playerSpec.maxSpeed });
      ski.mode = mode; ski.assist = mode === 'sea' ? NaN : p.y;
      ski.reset(now);
      this.racers.push({
        ski, human, name: human ? 'Toi' : NAMES[i], passed: 0, finish: null, item: null, coins: 0, tricks: 0, missed: 0, px: p.x, pz: p.z, progress: 0, itemHeld: false, wrong: 0, idx: -1,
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
      const target = MAP.reef && this.mode === 'sea' && this.phase === 'race' && this.racers.some((r) => this.lap(r) >= 2) ? TIDE : 0;
      if (target && sea.tide === 0) this.events.push({ type: 'tide' });
      sea.tide = clamp(target, sea.tide - dt * 0.2, sea.tide + dt * 0.1);
    }

    for (const p of this.pickups) p.off = Math.max(0, p.off - dt);
    for (const r of this.racers) {
      const auto = !r.human || r.finish !== null;
      const c = auto ? this.drive(r, dt) : { ...input };
      if (idle) { c.throttle = c.brake = 0; c.steer = 0; c.jump = c.turbo = c.item = c.drift = false; c.up = 0; }
      this.locate(r);
      r.px = r.ski.x; r.pz = r.ski.z;
      r.ski.update(dt, now, c);
      r.tricks += r.ski.tricked;
      if (c.item && !r.itemHeld) this.useItem(r);
      r.itemHeld = c.item;
      if (idle) continue;
      if (this.phase === 'race') { this.track(r, now, dt); if (r.human && r.finish === null) this.guide(r, now, dt); }
      this.collect(r);
    }
    this.contacts();
    this.fly(dt);
    if (this.mode === 'deep' && !idle) this.wild(dt);
  }

  /** Monde sous-marin : zones traversées, poissons à croquer, frénésie et requin géant. */
  private wild(dt: number) {
    const r = this.player, k = r.ski, w = zoneWeights(TRACK[Math.max(r.idx, 0)].s / TRACK_LENGTH), zone = w.indexOf(Math.max(...w));
    if (zone !== this.zone) { this.zone = zone; this.events.push({ type: 'zone', n: zone }); }
    if (k.rage > 0) this.hunger = k.rage / 6;
    for (const p of this.prey) {
      if (p.off) { p.off = Math.max(0, p.off - dt); continue; }
      const dx = p.hx - k.x, dy = p.hy - k.y, dz = p.hz - k.z, d = Math.hypot(dx, dy, dz) || 1, flee = d < 14 ? (1 - d / 14) * 2.2 / d : 0;
      p.x = p.hx + dx * flee; p.y = p.hy + dy * flee; p.z = p.hz + dz * flee;
      if (d > 3.2 + k.spec.radius * 0.4) continue;
      p.off = 22;
      this.events.push({ type: 'bite', x: p.x, y: p.y, z: p.z });
      k.turbo = Math.min(1, k.turbo + 0.025);
      if (this.prey.filter((o) => o.school === p.school && o.off).length === SCHOOL) { r.coins += 3; this.events.push({ type: 'feast' }); }
      if (k.rage === 0 && (this.hunger += 0.05) >= 1) { k.rage = 6; this.events.push({ type: 'frenzy' }); }
    }

    let h = this.hunter;
    const lap = this.phase === 'free' ? 1 + Math.floor(this.time / 60) : this.lap(r);
    if (!h && zone === 3 && w[3] > 0.8 && this.hunted !== lap && r.finish === null) {
      this.hunted = lap;
      h = this.hunter = { x: k.x, y: k.y, z: k.z, heading: k.heading, gap: 34, side: lap % 2 ? 1 : -1, leaving: 0 };
      this.events.push({ type: 'hunt' });
    }
    if (!h) return;
    const leave = (type: 'bitten' | 'scared' | 'escaped', coins: number) => { h.leaving = 0.01; r.coins += coins; this.events.push({ type }); };
    if (h.leaving) { h.gap += dt * 17; if ((h.leaving += dt) > 3) { this.hunter = null; return; } }
    else {
      h.gap = Math.min(36, h.gap + (k.speed - k.spec.maxSpeed * 0.9) * dt);
      if (zone !== 3 || r.finish !== null) leave('escaped', 5);
      else if (k.rage > 0 && h.gap < 26) leave('scared', 10);
      else if (h.gap < 4) { k.hit(0.3, 4); leave('bitten', 0); }
    }
    // Il nage de front, un peu en avant : on le voit arriver
    const s = Math.sin(k.heading), c = Math.cos(k.heading), f = h.leaving ? 12 + h.leaving * 10 : 3 + h.gap * 0.55, x = k.x - c * h.side * h.gap + s * f, z = k.z + s * h.side * h.gap + c * f;
    h.y = Math.max(groundHeight(x, z) + 3.5, k.y + 1.2 - h.leaving * 3);
    h.x = x; h.z = z; h.heading = k.heading + h.side * (h.leaving ? -0.8 : 0.32);
  }

  /** Situe le concurrent sur le circuit et lui suggère une altitude. */
  private locate(r: Racer) {
    const n = TRACK.length, k = r.ski;
    let best = 1e9, idx = Math.max(r.idx, 0);
    const from = r.idx < 0 ? 0 : r.idx - 12, to = r.idx < 0 ? n : r.idx + 16;
    for (let i = from; i < to; i++) { const p = TRACK[(i + n) % n], d = (p.x - k.x) ** 2 + (p.z - k.z) ** 2; if (d < best) { best = d; idx = (i + n) % n; } }
    r.idx = best > 60 ** 2 ? -1 : idx;
    if (this.mode !== 'sea') k.assist = at(TRACK[idx].s + k.speed * 0.5).y;
    else k.assist = k.fly > 1.2 ? 9 : 5;
  }

  /** Contresens ou sortie de route : on prévient, puis on remet sur le bon chemin. */
  private guide(r: Racer, now: number, dt: number) {
    const k = r.ski;
    let near = TRACK[0], best = 1e9;
    for (const p of TRACK) { const d = (p.x - k.x) ** 2 + (p.z - k.z) ** 2; if (d < best) { best = d; near = p; } }
    const back = k.vx * near.tx + k.vz * near.tz < -0.35 * k.speed && k.speed > 5 && Math.cos(k.heading - headingOf(near)) < -0.2;
    const lost = best > (MAP.reef ? 150 : 105) ** 2;
    if (!back && !lost) { r.wrong = Math.max(0, r.wrong - dt * 2); return; }
    const before = r.wrong;
    r.wrong += dt;
    if (before < 0.9 && r.wrong >= 0.9) this.events.push({ type: 'wrong' });
    if (r.wrong < 2.6) return;
    // Au plus près, mais jamais au-delà du prochain checkpoint
    const prev = r.passed ? GATES[(r.passed - 1) % GATES.length].s : TRACK_LENGTH - 12, ahead = (s: number) => (s - prev + TRACK_LENGTH) % TRACK_LENGTH;
    if (ahead(near.s) < (ahead(this.nextGate(r).s) || TRACK_LENGTH)) this.putBack(r, near, now); else this.respawn(r, now);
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
    if (r.missed && (r.missed += dt) > (r.human ? 3.2 : 1)) this.respawn(r, now);
    const n = this.nextGate(r);
    r.progress = Math.floor(r.passed / GATES.length) * TRACK_LENGTH + n.s - Math.hypot(k.x - n.x, k.z - n.z);
  }

  /** Replace au dernier checkpoint franchi, lancé dans le bon sens. */
  respawn(r: Racer, now: number) {
    this.putBack(r, r.passed ? GATES[(r.passed - 1) % GATES.length] : at(-12), now);
  }

  private putBack(r: Racer, last: Sample, now: number) {
    const h = headingOf(last);
    if (this.mode !== 'sea') r.ski.assist = last.y;
    r.ski.place(last.x + last.tx * 2, last.z + last.tz * 2, h, now);
    r.ski.vx = last.tx * 12; r.ski.vz = last.tz * 12;
    r.px = r.ski.x; r.pz = r.ski.z; r.missed = r.wrong = 0; r.idx = r.brain.idx = -1; r.brain.stuck = 0;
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
    c.up = this.mode === 'sea' ? 0 : clamp((aim.y + Math.sin(this.time * 0.5 + b.phase) * 1.5 - k.y) * 0.25, -1, 1);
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
    const k = r.ski, fly = this.mode !== 'sea', say = (type: 'coin' | 'box' | 'mine' | 'pad') => { if (r.human) this.events.push({ type }); };
    for (const p of this.pickups) {
      if (p.off || Math.abs(p.x - k.x) > 5 || Math.abs(p.z - k.z) > 5) continue;
      const d = Math.hypot(p.x - k.x, p.z - k.z), high = fly ? Math.abs(k.y - p.y) : k.y - k.water.h - Math.max(k.spec.ride, 0);
      if (p.type === 'coin') { if (r.human && d < 2.8 && high < 4) { p.off = 12; r.coins++; say('coin'); } }
      else if (p.type !== 'mine' && p.type !== 'pad') { if (d < 3 && high < 4) { p.off = 4; if (!r.item) { r.item = p.type; r.brain.useIn = 1 + Math.random() * 4; } say('box'); } }
      else if (p.type === 'mine') { if (d < 2.3 && high < (fly ? 2.4 : 1.6)) { p.off = 10; k.hit(0.35, 6); say('mine'); } }
      else if (d < 3.6 && high < 5 && k.boost < 0.9) { k.boost = 1.4; say('pad'); }
    }
  }

  private useItem(r: Racer) {
    if (!r.item) return;
    const item = r.item, k = r.ski;
    r.item = null;
    if (item === 'shield') k.shield = 8;
    else if (item === 'speed') { k.turbo = Math.min(1, k.turbo + 0.5); k.boost = 2.4; }
    else if (item === 'jetpack') { k.fly = 5.5; k.vy = 7; k.boost = Math.max(k.boost, 1); }
    else {
      // Vise le premier concurrent devant, à portée
      const ahead = this.racers.filter((o) => o !== r && o.finish === null && o.progress > r.progress && Math.hypot(o.ski.x - k.x, o.ski.z - k.z) < 170).sort((a, b) => a.progress - b.progress)[0] ?? null;
      const s = Math.sin(k.heading), c = Math.cos(k.heading), v = k.speed + 22;
      this.missiles.push({ x: k.x + s * 3, y: k.y + 1, z: k.z + c * 3, vx: s * v, vy: 0, vz: c * v, owner: r, target: ahead, life: 4.5 });
      if (r.human) this.events.push({ type: 'fire' }); else if (ahead?.human) this.events.push({ type: 'warn' });
      return;
    }
    if (r.human) this.events.push({ type: item });
  }

  /** Fusées à tête chercheuse. */
  private fly(dt: number) {
    this.missiles = this.missiles.filter((m) => {
      m.life -= dt;
      const t = m.target?.ski, v = Math.min(Math.hypot(m.vx, m.vy, m.vz) + dt * 30, 68);
      if (t) {
        const dx = t.x + t.vx * 0.12 - m.x, dy = t.y + 0.6 - m.y, dz = t.z + t.vz * 0.12 - m.z, d = Math.hypot(dx, dy, dz) || 1, k = 1 - Math.exp(-dt * 5);
        m.vx += ((dx / d) * v - m.vx) * k; m.vy += ((dy / d) * v - m.vy) * k; m.vz += ((dz / d) * v - m.vz) * k;
      }
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      const hit = this.racers.find((r) => r !== m.owner && Math.hypot(r.ski.x - m.x, r.ski.y + 0.5 - m.y, r.ski.z - m.z) < r.ski.spec.radius + 2);
      if (hit) {
        hit.ski.hit(0.2, 8); hit.ski.fly = 0;
        if (m.owner.human) this.events.push({ type: 'touch' });
      }
      if (!hit && m.life > 0 && groundHeight(m.x, m.z) < m.y + 1) return true;
      this.events.push({ type: 'boom', x: m.x, y: m.y, z: m.z });
      return false;
    });
  }

  /** Chocs entre véhicules et aspiration. */
  private contacts() {
    for (const r of this.racers) r.ski.draft = false;
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < this.racers.length; j++) {
      const a = this.racers[i].ski, b = this.racers[j].ski, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01;
      if (d > 20) continue;
      const min = a.spec.radius + b.spec.radius;
      if (d < min && Math.abs(a.y - b.y) < (this.mode === 'sea' ? 1.4 : 2.2)) {
        const nx = dx / d, nz = dz / d, wa = b.spec.mass / (a.spec.mass + b.spec.mass), push = min - d;
        a.x -= nx * push * wa; a.z -= nz * push * wa; b.x += nx * push * (1 - wa); b.z += nz * push * (1 - wa);
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        const hot = a.rage > 0 ? b : b.rage > 0 ? a : null;
        if (hot && hot.rage === 0 && hot.speed > 12) { hot.hit(0.35, 5); this.events.push({ type: 'touch' }); }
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
