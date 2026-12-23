import { OCTANTS, type Elev } from "@/game/kernel";

export type Palette = {
  bg: string;
  surface: string;
  fg: string;
  muted: string;
  brass: string;
  eclipse: string;
  line: string;
};

export const FALLBACK: Palette = {
  bg: "#0b1020",
  surface: "#141a2b",
  fg: "#e7dcc4",
  muted: "#8d866f",
  brass: "#c9a36a",
  eclipse: "#e85d4c",
  line: "#2a3348",
};

export function readPalette(): Palette {
  const s = getComputedStyle(document.documentElement);
  const pick = (name: keyof Palette) => {
    const v = s.getPropertyValue(`--color-${name}`).trim();
    return v || FALLBACK[name];
  };
  return {
    bg: pick("bg"),
    surface: pick("surface"),
    fg: pick("fg"),
    muted: pick("muted"),
    brass: pick("brass"),
    eclipse: pick("eclipse"),
    line: pick("line"),
  };
}

export type Star = { x: number; y: number; a: number };

export type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  eclipse: boolean;
};

export type Floater = { text: string; x: number; y: number; life: number; max: number };

export type Scene = {
  w: number;
  h: number;
  time: number;
  reduced: boolean;
  sun: number;
  earth: number;
  moon: number;
  elev: Elev;
  meridian: 0 | 1;
  tick: number;
  endTick: number;
  phase: "wind" | "arming" | "open" | "between" | "end";
  targetOctant: number;
  targetAz: number;
  windowLeft: number;
  flash: number;
  flashEclipse: boolean;
  trauma: number;
  shake: boolean;
  stars: Star[];
  sparks: Spark[];
  floaters: Floater[];
  palette: Palette;
  wildcardCp?: number;
  wildcardSwapped?: boolean;
};

function rgba(hex: string, a: number): string {
  const h = hex.replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return `rgba(231,220,196,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Azimuth 0 is north. Values increase clockwise. Canvas y grows downward. */
export function azToRad(az: number): number {
  return -Math.PI / 2 + (az / 256) * Math.PI * 2;
}

export function approachAz(cur: number, target: number, dt: number, k: number): number {
  let d = (target - cur) % 256;
  if (d > 128) d -= 256;
  if (d < -128) d += 256;
  const next = cur + d * (1 - Math.exp(-k * dt));
  return ((next % 256) + 256) % 256;
}

function polar(cx: number, cy: number, r: number, az: number): [number, number] {
  const a = azToRad(az);
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, disp: { sun: number; earth: number; moon: number }): void {
  const { w, h, palette: p } = scene;
  const shakeAmp = scene.shake && !scene.reduced ? scene.trauma * scene.trauma : 0;
  const ox = Math.sin(scene.time * 41) * 7 * shakeAmp;
  const oy = Math.cos(scene.time * 35) * 5 * shakeAmp;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5 + ox;
  const cy = h * 0.5 + oy;
  const R = Math.min(w, h) * 0.38;

  const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, Math.max(w, h) * 0.7);
  g.addColorStop(0, rgba(p.surface, 0.95));
  g.addColorStop(1, rgba(p.bg, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < scene.stars.length; i++) {
    const s = scene.stars[i];
    const tw = scene.reduced ? 1 : 0.65 + 0.35 * Math.sin(scene.time * 1.4 + i);
    ctx.fillStyle = rgba(p.fg, s.a * tw);
    ctx.fillRect(s.x * w, s.y * h, i % 5 === 0 ? 2 : 1.2, i % 5 === 0 ? 2 : 1.2);
  }

  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = rgba(p.line, 0.9);
  ctx.lineWidth = 1;
  for (const scale of [1, 0.78, 0.56]) {
    ctx.beginPath();
    ctx.arc(0, 0, R * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  const progress = scene.endTick > 0 ? Math.min(1, scene.tick / scene.endTick) : 0;
  ctx.beginPath();
  ctx.strokeStyle = rgba(p.brass, 0.85);
  ctx.lineWidth = 2;
  ctx.arc(0, 0, R * 1.08, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 64; i++) {
    const major = i % 8 === 0;
    const a = azToRad(i * 4);
    const inner = R * (major ? 1.02 : 1.05);
    const outer = R * 1.12;
    ctx.beginPath();
    ctx.strokeStyle = major ? rgba(p.fg, 0.75) : rgba(p.muted, 0.45);
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
    ctx.stroke();
  }

  ctx.fillStyle = p.muted;
  ctx.font = `${Math.max(11, R * 0.08)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const labelR = R * 1.24;
  for (let i = 0; i < 8; i++) {
    if (R < 120 && i % 2 === 1) continue;
    const [x, y] = polar(0, 0, labelR, i * 32);
    ctx.fillText(OCTANTS[i], x, y);
  }

  const live = scene.phase === "arming" || scene.phase === "open";
  if (live) {
    const a0 = azToRad(scene.targetOctant * 32);
    const a1 = azToRad((scene.targetOctant + 1) * 32);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R * 1.01, a0, a1);
    ctx.closePath();
    const pulse = scene.reduced ? 0.22 : 0.16 + 0.1 * Math.sin(scene.time * 6);
    ctx.fillStyle = rgba(scene.phase === "open" ? p.brass : p.fg, pulse);
    ctx.fill();

    if (scene.phase === "open") {
      const left = Math.max(0, Math.min(1, scene.windowLeft));
      ctx.beginPath();
      ctx.strokeStyle = rgba(p.brass, 0.95);
      ctx.lineWidth = 3;
      ctx.arc(0, 0, R * 0.56, a0, a0 + (a1 - a0) * left);
      ctx.stroke();
      const [nx, ny] = polar(0, 0, R * 0.56, scene.targetAz);
      ctx.fillStyle = p.brass;
      ctx.beginPath();
      ctx.arc(nx, ny, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.strokeStyle = rgba(scene.meridian ? p.brass : p.muted, scene.meridian ? 0.9 : 0.45);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, scene.meridian ? -R : 0);
  ctx.lineTo(0, scene.meridian ? 0 : R);
  ctx.stroke();

  drawCommandPhaseLock(ctx, R, scene);
  drawAnalemma(ctx, R, scene);

  drawBody(ctx, R * 0.92, disp.sun, p.brass, "sun", R);
  drawBody(ctx, R * 0.74, disp.earth, p.fg, "earth", R);
  const moonR = scene.elev === 2 ? R * 0.02 : scene.elev === 1 ? R * 0.4 : R * 0.56;
  drawBody(ctx, moonR, disp.moon, p.fg, "moon", R);

  ctx.fillStyle = rgba(p.brass, 0.9);
  ctx.fillRect(-3, -0.5, 6, 1);
  ctx.fillRect(-0.5, -3, 1, 6);

  if (scene.flash > 0) {
    ctx.beginPath();
    ctx.fillStyle = rgba(scene.flashEclipse ? p.eclipse : p.brass, scene.flash * 0.28);
    ctx.arc(0, 0, R * 1.05, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const s of scene.sparks) {
    const t = s.life / s.max;
    ctx.fillStyle = rgba(s.eclipse ? p.eclipse : p.brass, t);
    ctx.fillRect(s.x - 1.2, s.y - 1.2, 2.4, 2.4);
  }

  ctx.font = `600 ${Math.max(16, R * 0.12)}px "Cormorant Garamond", Georgia, serif`;
  for (const f of scene.floaters) {
    ctx.fillStyle = rgba(p.fg, Math.max(0, f.life / f.max));
    ctx.fillText(f.text, f.x, f.y);
  }

  ctx.restore();
}

export function aegeanFrameOffset(wildcardCp = 0x10137, swapped = false): {
  cp: number;
  digit: number;
  glyph: string;
  repunitOffset: number;
} {
  const clamped = Math.max(0x10137, Math.min(0x1013f, wildcardCp));
  const rawDigit = clamped - 0x10137 + 1;
  const digit = swapped ? 10 - rawDigit : rawDigit;
  const cp = 0x10137 + (digit - 1);
  return {
    cp,
    digit,
    glyph: String.fromCodePoint(cp),
    repunitOffset: digit * 11111,
  };
}

function drawCommandPhaseLock(ctx: CanvasRenderingContext2D, R: number, scene: Scene): void {
  const p = scene.palette;
  const s = R * 0.28;
  const loopR = s * 0.42;
  const cell = (s * 2) / 16;

  ctx.save();

  // 1. Center square of the command-key (⌘) carrying the 16x16 Latin diagonal
  ctx.strokeStyle = rgba(p.line, 0.55);
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 16; i++) {
    const pos = -s + i * cell;
    ctx.fillStyle = rgba(p.brass, 0.22);
    ctx.fillRect(pos, pos, cell, cell);
  }
  ctx.strokeStyle = rgba(p.brass, 0.65);
  ctx.lineWidth = 1.25;
  ctx.strokeRect(-s, -s, s * 2, s * 2);

  // 2. Four corner loops of ⌘ anchored at (±s, ±s) along NW / NE / SE / SW
  const corners: [number, number][] = [
    [-s, -s],
    [s, -s],
    [s, s],
    [-s, s],
  ];
  for (const [lx, ly] of corners) {
    ctx.beginPath();
    ctx.arc(lx, ly, loopR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. Hemisphere phase-lock arc (zenith = upper half, nadir = lower half)
  const startA = scene.meridian ? Math.PI : 0;
  const endA = scene.meridian ? Math.PI * 2 : Math.PI;
  ctx.beginPath();
  ctx.strokeStyle = rgba(p.brass, 0.9);
  ctx.lineWidth = 2.5;
  ctx.arc(0, 0, R * 0.99, startA, endA);
  ctx.stroke();

  ctx.restore();
}

function drawAnalemma(ctx: CanvasRenderingContext2D, R: number, scene: Scene): void {
  const p = scene.palette;
  const off = aegeanFrameOffset(scene.wildcardCp, scene.wildcardSwapped);

  ctx.beginPath();
  for (let i = 0; i <= 96; i++) {
    const th = (i / 96) * Math.PI * 2;
    const x = Math.sin(th) * Math.cos(th) * R * 0.22;
    const y = Math.cos(th) * R * 0.32;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = rgba(p.brass, 0.55);
  ctx.lineWidth = 1.25;
  ctx.stroke();

  const phaseTick = (scene.tick + off.repunitOffset) % 68;
  const th = (phaseTick / 68) * Math.PI * 2;
  const bx = Math.sin(th) * Math.cos(th) * R * 0.22;
  const by = Math.cos(th) * R * 0.32;
  ctx.fillStyle = p.eclipse;
  ctx.beginPath();
  ctx.arc(bx, by, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba(p.fg, 0.8);
  ctx.font = `${Math.max(11, R * 0.075)}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${off.glyph} +${off.repunitOffset}`, bx + 7, by);
}

function drawBody(
  ctx: CanvasRenderingContext2D,
  r: number,
  az: number,
  color: string,
  kind: "sun" | "earth" | "moon",
  R: number,
): void {
  const [x, y] = polar(0, 0, r, az);
  const s = Math.max(7, R * 0.055);
  ctx.save();
  ctx.translate(x, y);
  if (kind === "sun") {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (s * 0.7), Math.sin(a) * (s * 0.7));
      ctx.lineTo(Math.cos(a) * (s * 1.35), Math.sin(a) * (s * 1.35));
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "earth") {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(0, s);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.45, s, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, Math.PI * 2);
    ctx.arc(s * 0.45, -s * 0.05, s * 0.82, 0, Math.PI * 2);
    ctx.fill("evenodd");
  }
  ctx.restore();
}

export function spawnBurst(sparks: Spark[], eclipse: boolean): void {
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const sp = 30 + (i % 5) * 12;
    sparks.push({
      x: 0,
      y: 0,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.55,
      max: 0.55,
      eclipse,
    });
  }
  if (sparks.length > 80) sparks.splice(0, sparks.length - 80);
}

export function stepSparks(sparks: Spark[], floaters: Floater[], dt: number): void {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.life <= 0) sparks.splice(i, 1);
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt;
    f.y -= 18 * dt;
    if (f.life <= 0) floaters.splice(i, 1);
  }
}
