import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ski, type Controls } from '../src/physics.ts';
import { COLLIDERS, MAP, groundHeight } from '../src/terrain.ts';
import { sampleWaves } from '../src/waves.ts';

const idle: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false, up: 0 };
function run(ski: Ski, seconds: number, c: Partial<Controls>, t0 = 0, each?: (t: number) => void) {
  for (let i = 1; i <= seconds * 60; i++) { ski.update(1 / 60, t0 + i / 60, { ...idle, ...c }); each?.(t0 + i / 60); }
}

test('la pente des vagues correspond à leur hauteur', () => {
  const o = () => ({ h: 0, gx: 0, gz: 0, dt: 0 }), e = 1e-3;
  for (let i = 0; i < 50; i++) {
    const x = i * 0.7 - 20, z = i * 0.4 - 10, t = i * 1.3; // zone de fond plat
    const s = sampleWaves(x, z, t, o());
    assert.ok(Math.abs((sampleWaves(x + e, z, t, o()).h - sampleWaves(x - e, z, t, o()).h) / (2 * e) - s.gx) < 1e-2);
    assert.ok(Math.abs((sampleWaves(x, z, t + e, o()).h - sampleWaves(x, z, t - e, o()).h) / (2 * e) - s.dt) < 1e-2);
  }
});

test('au repos, le jet-ski flotte sur la surface', () => {
  const ski = new Ski();
  run(ski, 20, {}, 0, () => assert.ok(Math.abs(ski.y - ski.water.h) < 0.35));
});

test('accélère vite et reste sous une vitesse plausible', () => {
  const ski = new Ski(); let max = 0;
  run(ski, 4, { throttle: 1 }, 0, () => { max = Math.max(max, ski.speed); });
  assert.ok(max > 24 && max < 48, `max ${max}`);
});

test('tourner à droite va vers la droite', () => {
  const ski = new Ski(); // cap +Z : la droite est -X
  run(ski, 1.5, { throttle: 1, steer: 1 });
  assert.ok(ski.x < -1, `x ${ski.x}`);
});

test('le saut décolle puis retombe', () => {
  const ski = new Ski(); let air = 0;
  run(ski, 1, { throttle: 1 });
  run(ski, 2, { throttle: 1, jump: true }, 1, () => { if (ski.airborne) air++; });
  assert.ok(air > 25 && air < 115, `air ${air}`);
});

test('le dérapage donne un boost à la sortie', () => {
  const ski = new Ski();
  run(ski, 2, { throttle: 1, steer: 1 });
  run(ski, 1.5, { throttle: 1, steer: 1, drift: true }, 2);
  run(ski, 0.1, { throttle: 1 }, 3.5);
  assert.ok(ski.boost > 0.3);
});

test('on ne traverse ni les îles ni les piliers, depuis tous les angles', () => {
  for (const o of [...MAP.islands, ...COLLIDERS]) for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2, ski = new Ski(o.x + Math.sin(ang) * (o.r + 25), o.z + Math.cos(ang) * (o.r + 25), ang + Math.PI);
    if (groundHeight(ski.x, ski.z) > -4) continue;
    run(ski, 12, { throttle: 1 }, 0, () => {
      assert.ok(Number.isFinite(ski.x + ski.y + ski.z));
      assert.ok(groundHeight(ski.x, ski.z) < 1.5, 'dans les terres');
      for (const c of COLLIDERS) assert.ok(Math.hypot(ski.x - c.x, ski.z - c.z) > c.r - 0.5);
    });
  }
});
