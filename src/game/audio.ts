/** Tiny synthesized instrument. Unlocked only inside a user gesture. */

type Engine = {
  ctx: AudioContext;
  master: GainNode;
  sfx: GainNode;
};

let engine: Engine | null = null;
let muted = false;

function ensure(): Engine | null {
  if (engine) return engine;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC({ latencyHint: "interactive" });
  const master = ctx.createGain();
  const sfx = ctx.createGain();
  master.gain.value = 0.75;
  sfx.connect(master);
  master.connect(ctx.destination);
  engine = { ctx, master, sfx };
  return engine;
}

export function unlockAudio(): void {
  const e = ensure();
  if (e && e.ctx.state === "suspended") void e.ctx.resume();
}

export function resumeAudio(): void {
  if (engine && engine.ctx.state === "suspended") void engine.ctx.resume();
}

export function setMuted(next: boolean): void {
  muted = next;
  if (!engine) return;
  engine.master.gain.setTargetAtTime(next ? 0 : 0.75, engine.ctx.currentTime, 0.02);
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0): void {
  if (muted) return;
  const e = engine;
  if (!e) return;
  const t = e.ctx.currentTime;
  const o = e.ctx.createOscillator();
  const g = e.ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(40, freq), t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(e.sfx);
  o.start(t);
  o.stop(t + dur + 0.03);
  o.onended = () => {
    o.disconnect();
    g.disconnect();
  };
}

export const sfx = {
  arm() {
    tone(494, 0.09, "sine", 0.05);
  },
  open() {
    tone(740, 0.07, "triangle", 0.045);
  },
  flip() {
    tone(330, 0.05, "sine", 0.04);
  },
  lock() {
    tone(392, 0.16, "sine", 0.09);
    tone(523, 0.2, "sine", 0.06);
    tone(784, 0.28, "triangle", 0.04);
  },
  miss() {
    tone(146, 0.22, "triangle", 0.06, -50);
    tone(110, 0.28, "sine", 0.04);
  },
  win() {
    tone(523, 0.16, "sine", 0.08);
    tone(659, 0.22, "sine", 0.06);
    tone(784, 0.36, "triangle", 0.05);
  },
  lose() {
    tone(220, 0.18, "triangle", 0.06, -60);
    tone(130, 0.4, "sine", 0.05, -40);
  },
};
