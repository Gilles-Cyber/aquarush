// Clavier (positions physiques : ZQSD et WASD fonctionnent tous deux) et tactile.
import type { Controls } from './physics.ts';

export const isTouch = matchMedia('(pointer: coarse)').matches;

export class Input {
  readonly state: Controls = { steer: 0, throttle: 0, brake: 0, drift: false, jump: false, turbo: false, item: false, up: 0 };
  private keys = new Set<string>();
  private touch = { steer: 0, drift: false, jump: false, brake: false, turbo: false, item: false };
  private pad: { id: number; x: number } | null = null;

  constructor(onKey: (code: string) => void) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.body.dataset.screen === 'race' && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); onKey(e.code); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    const zone = document.getElementById('steer')!, knob = zone.firstElementChild as HTMLElement;
    const move = (e: PointerEvent) => {
      if (this.pad?.id !== e.pointerId) return;
      const d = Math.max(-1, Math.min(1, (e.clientX - this.pad.x) / 55));
      this.touch.steer = Math.sign(d) * Math.abs(d) ** 1.3;
      knob.style.transform = `translateX(${d * 45}px)`;
    };
    const end = (e: PointerEvent) => { if (this.pad?.id === e.pointerId) { this.pad = null; this.touch.steer = 0; knob.style.transform = ''; } };
    zone.addEventListener('pointerdown', (e) => { zone.setPointerCapture(e.pointerId); this.pad = { id: e.pointerId, x: e.clientX }; });
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    for (const name of ['drift', 'jump', 'brake', 'turbo', 'item'] as const) {
      const b = document.getElementById(`t-${name}`)!;
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.touch[name] = true; });
      for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { this.touch[name] = false; });
    }
  }

  read(): Controls {
    const on = (...c: string[]) => c.some((k) => this.keys.has(k));
    const s = this.state;
    s.steer = Math.max(-1, Math.min(1, Number(on('ArrowRight', 'KeyD')) - Number(on('ArrowLeft', 'KeyA')) + this.touch.steer));
    s.brake = on('ArrowDown', 'KeyS') || this.touch.brake ? 1 : 0;
    s.throttle = on('ArrowUp', 'KeyW') || (isTouch && !s.brake) ? 1 : 0;
    s.drift = on('ShiftLeft', 'ShiftRight') || this.touch.drift;
    s.jump = on('Space') || this.touch.jump;
    s.turbo = on('KeyX') || this.touch.turbo;
    s.item = on('KeyC') || this.touch.item;
    s.up = Number(s.jump) - Number(s.drift); // en vol et en plongée : monter, descendre
    return s;
  }
}
