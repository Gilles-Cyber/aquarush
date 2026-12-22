import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../src/race.ts';
import { REEF, groundHeight } from '../src/terrain.ts';
import { TRACK, TRACK_LENGTH, at } from '../src/track.ts';
import { VEHICLES, upgraded } from '../src/vehicles.ts';
import { applyResult, buyUpgrade, fresh, levelOf } from '../src/save.ts';
import { sea } from '../src/waves.ts';
import { Ski } from '../src/physics.ts';

const idle = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false };

test('le circuit est navigable sur toute sa largeur utile', () => {
  assert.ok(TRACK_LENGTH > 1100 && TRACK_LENGTH < 1900, `${TRACK_LENGTH}`);
  for (const p of TRACK) for (const lat of [-12, 0, 12]) {
    const q = at(p.s, lat);
    assert.ok(groundHeight(q.x, q.z) < -1.5, `haut-fond en ${q.x.toFixed()},${q.z.toFixed()}`);
  }
});

for (const v of VEHICLES) for (const d of [0, 2]) test(`course complète : ${v.name}, difficulté ${d}`, () => {
  const race = new Race(v.spec, v.spec, d, 0);
  let t = 0, respawns = 0, tide = 0;
  // Le « joueur » est confié au pilote automatique en le déclarant non humain
  race.player.human = false; race.player.brain.skill = 0.95;
  const respawn = race.respawn.bind(race);
  race.respawn = (r, n) => { respawns++; respawn(r, n); };
  while (race.racers.some((r) => r.finish === null) && t < 300) { t += 1 / 60; race.update(1 / 60, t, idle); tide = Math.max(tide, sea.tide); race.events.length = 0; }
  const times = race.order.map((r) => r.finish?.toFixed(1));
  console.log(v.id, d, times.join(' '), 'replacements', respawns, 'figures', race.racers.map((r) => r.tricks).join(','));
  assert.ok(race.racers.every((r) => r.finish !== null), 'tous arrivent');
  assert.ok(respawns <= 3, `replacements ${respawns}`);
  assert.ok(tide > 1.2);
});

test('le récif bloque à marée basse et s’ouvre à marée haute', () => {
  const x = (REEF.x0 + REEF.x1) / 2, cross = (tide: number) => {
    sea.tide = tide;
    const k = new Ski(x, REEF.z0 + 60, Math.PI);
    k.reset(0);
    for (let i = 1; i < 60 * 6; i++) k.update(1 / 60, i / 60, { ...idle, throttle: 1 });
    sea.tide = 0;
    return k.z < REEF.z0 - 15;
  };
  assert.equal(cross(0), false);
  assert.equal(cross(1.25), true);
});

test('progression : le bateau arrive en 2 à 4 courses, même en finissant 3e', () => {
  const s = fresh(); let n = 0;
  while (levelOf(s.xp).level < 3) { applyResult(s, { place: 3, time: 170, coins: 15, tricks: 2 }); n++; }
  assert.ok(n >= 2 && n <= 4, `${n}`);
  assert.ok(buyUpgrade(s, 0));
  assert.ok(s.coins >= 0 && s.upgrades.jetski[0] === 1);
  assert.ok(upgraded(VEHICLES[0].spec, s.upgrades.jetski).maxSpeed > VEHICLES[0].spec.maxSpeed);
});
