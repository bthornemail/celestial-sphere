/** Integer celestial kernel. Simulation never leaves uint8 / uint16. */

export const REPETEND = 0x001d;
export const SEED_BASE = 0x3c;
export const AZ_MASK = 0xff;
export const MAX_FAULTS = 4;
export const CROSSINGS = 6;
export const LEAD = 18;
export const ARM_PREP = 22;
export const WINDOW = 32;
export const DWELL = 14;
export const CYCLE = ARM_PREP + WINDOW + DWELL;
export const STEP_HZ = 12;

export const OCTANTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

export const PERMS = [
  "Sun · Earth · Moon",
  "Sun · Moon · Earth",
  "Earth · Sun · Moon",
  "Earth · Moon · Sun",
  "Moon · Sun · Earth",
  "Moon · Earth · Sun",
] as const;

export type Bit = 0 | 1;
export type Elev = 0 | 1 | 2;
export type Band = "pole" | "mid" | "horizon" | "miss";
export type PhaseName = "wind" | "arming" | "open" | "between" | "end";

export type SeedConfig = {
  parallax: number;
  meridian: Bit;
  perm3: number;
};

export type Crossing = {
  armTick: number;
  openTick: number;
  closeTick: number;
  requiredMeridian: Bit;
  requiredOctant: number;
  requiredAz: number;
};

export type Rules = {
  seed: number;
  word: number;
  sunStep: number;
  earthStep: number;
  sunSign: number;
  earthSign: number;
  crossings: Crossing[];
  endTick: number;
};

export type Verdict = { hit: boolean; band: Band; base: number };

export function u8(n: number): number {
  return n & 255;
}

export function u16(n: number): number {
  return n & 0xffff;
}

export function rotl16(x: number, n: number): number {
  const s = n & 15;
  const v = u16(x);
  if (s === 0) return v;
  return u16((v << s) | (v >>> (16 - s)));
}

export function rotr16(x: number, n: number): number {
  const s = n & 15;
  const v = u16(x);
  if (s === 0) return v;
  return u16((v >>> s) | (v << (16 - s)));
}

/** rotl16(x,1) XOR rotl16(x,3) XOR rotr16(x,2) XOR 0x001D */
export function deltaLaw(x: number): number {
  return u16(rotl16(x, 1) ^ rotl16(x, 3) ^ rotr16(x, 2) ^ REPETEND);
}

export function seedWord(cfg: SeedConfig): number {
  return (clampPerm(cfg.perm3) * 2 + (cfg.meridian & 1)) & 15;
}

export function omiSeed(cfg: SeedConfig): number {
  const packed = seedWord(cfg);
  return deltaLaw(SEED_BASE + u16(cfg.parallax) + (packed << 8));
}

export function clampPerm(p: number): number {
  return ((p % 6) + 6) % 6;
}

export function deriveRules(cfg: SeedConfig): Rules {
  const seed = omiSeed(cfg);
  const word = seedWord(cfg);
  let sunStep = 1 + (seed & 3);
  let earthStep = 1 + ((seed >>> 4) & 3);
  if (earthStep === sunStep) earthStep = (earthStep % 4) + 1;
  const sunSign = seed & 0x100 ? -1 : 1;
  const earthSign = seed & 0x200 ? -1 : 1;
  const crossings: Crossing[] = [];
  for (let i = 0; i < CROSSINGS; i++) {
    const armTick = LEAD + i * CYCLE;
    const mixed = deltaLaw(seed ^ (i * 0x1111) ^ (word << 4));
    const requiredOctant = (mixed >>> (i & 7)) & 7;
    crossings.push({
      armTick,
      openTick: armTick + ARM_PREP,
      closeTick: armTick + ARM_PREP + WINDOW,
      requiredMeridian: (((cfg.perm3 + i) ^ cfg.meridian) & 1) as Bit,
      requiredOctant,
      requiredAz: u8(requiredOctant * 32 + 16),
    });
  }
  const endTick = crossings[crossings.length - 1].closeTick;
  return { seed, word, sunStep, earthStep, sunSign, earthSign, crossings, endTick };
}

export function bodiesAt(rules: Rules, tick: number): { sun: number; earth: number } {
  const sun = u8(rules.seed + tick * rules.sunStep * rules.sunSign);
  const earth = u8((rules.seed >>> 8) + tick * rules.earthStep * rules.earthSign);
  return { sun, earth };
}

export function phaseAt(rules: Rules, tick: number): { name: PhaseName; index: number } {
  const cs = rules.crossings;
  if (tick >= cs[cs.length - 1].closeTick) return { name: "end", index: cs.length - 1 };
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (tick < c.armTick) return { name: i === 0 ? "wind" : "between", index: i };
    if (tick < c.openTick) return { name: "arming", index: i };
    if (tick < c.closeTick) return { name: "open", index: i };
  }
  return { name: "end", index: cs.length - 1 };
}

export function circularDist(a: number, b: number): number {
  const d = Math.abs(u8(a) - u8(b));
  return Math.min(d, 256 - d);
}

export function octantOf(az: number): number {
  return (u8(az) >>> 5) & 7;
}

/** Effective lens azimuth. Polar elevation collapses every azimuth to north. */
export function effectiveAz(elev: Elev, moon: number): number {
  return elev === 2 ? 0 : u8(moon);
}

export function judge(elev: Elev, moon: number, meridian: Bit, crossing: Crossing): Verdict {
  if (meridian !== crossing.requiredMeridian) return { hit: false, band: "miss", base: 0 };
  if (elev === 2) {
    if (crossing.requiredOctant === 0) return { hit: true, band: "pole", base: 640 };
    return { hit: false, band: "miss", base: 0 };
  }
  const az = u8(moon);
  if (octantOf(az) !== crossing.requiredOctant) return { hit: false, band: "miss", base: 0 };
  if (elev === 1) {
    if (circularDist(az, crossing.requiredAz) <= 10) return { hit: true, band: "mid", base: 280 };
    return { hit: false, band: "miss", base: 0 };
  }
  return { hit: true, band: "horizon", base: 120 };
}

/** (sun XOR earth) XNOR moon, on 8 bits, gated by the meridian repetend. */
export function tutulemmaWord(sun: number, earth: number, moon: number, meridian: Bit): number {
  const xnor = (~((u8(sun) ^ u8(earth)) ^ u8(moon))) & 255;
  const c = REPETEND & 255;
  return meridian ? xnor & c : xnor & (255 ^ c);
}

export function hex16(n: number): string {
  return u16(n).toString(16).toUpperCase().padStart(4, "0");
}

export function hex8(n: number): string {
  return u8(n).toString(16).toUpperCase().padStart(2, "0");
}

export function latinIndex(sun: number, earth: number): { row: number; col: number; diagonal: boolean } {
  const row = (u8(sun) >>> 4) & 15;
  const col = (u8(earth) >>> 4) & 15;
  return { row, col, diagonal: row === col };
}

export function countLatin(latin: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < 256; i++) if (latin[i] === 1) n++;
  return n;
}

export function turnHint(moon: number, elev: Elev, crossing: Crossing): string {
  const gate = crossing.requiredMeridian === 1 ? "zenith" : "nadir";
  if (elev === 2) {
    return crossing.requiredOctant === 0
      ? `Pole is collapsed on north. Gate must be ${gate}.`
      : "Pole only locks a north window. Lower the lens.";
  }
  const cur = octantOf(moon);
  if (cur !== crossing.requiredOctant) {
    let d = crossing.requiredOctant - cur;
    if (d > 4) d -= 8;
    if (d < -4) d += 8;
    const dir = d > 0 ? "clockwise" : "counterclockwise";
    return `Sweep the lens ${dir} into ${OCTANTS[crossing.requiredOctant]}. Gate ${gate}.`;
  }
  if (elev === 1 && circularDist(moon, crossing.requiredAz) > 10) {
    return `Inside ${OCTANTS[cur]}, slide onto notch 0x${hex8(crossing.requiredAz)}.`;
  }
  return `Lens holds ${OCTANTS[cur]}. Keep the gate on ${gate}.`;
}

export function skyStars(seed: number): { x: number; y: number; a: number }[] {
  const out: { x: number; y: number; a: number }[] = [];
  let n = seed || 1;
  for (let i = 0; i < 72; i++) {
    n = u16(Math.imul(n ^ (n >>> 7), 0x9e37) + i * 17);
    const x = ((n >>> 3) & 1023) / 1023;
    const y = ((n >>> 6) & 1023) / 1023;
    const a = 0.25 + ((n >>> 1) & 7) / 14;
    out.push({ x, y, a });
  }
  return out;
}

const SAVE_KEY = "meridian-sphere-v1";

export type Save = {
  version: 1;
  best: number;
  parallax: number;
  perm3: number;
  meridian: Bit;
  muted: boolean;
  shake: boolean;
};

export function defaultSave(): Save {
  return { version: 1, best: 0, parallax: 60, perm3: 0, meridian: 1, muted: false, shake: true };
}

export function loadSave(): Save {
  if (typeof localStorage === "undefined") return defaultSave();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const p = JSON.parse(raw) as Partial<Save>;
    if (p.version !== 1) return defaultSave();
    return {
      version: 1,
      best: Number(p.best) || 0,
      parallax: u16(Number(p.parallax) || 0),
      perm3: clampPerm(Number(p.perm3) || 0),
      meridian: p.meridian === 0 ? 0 : 1,
      muted: Boolean(p.muted),
      shake: p.shake !== false,
    };
  } catch {
    return defaultSave();
  }
}

export function writeSave(save: Save): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* private mode */
  }
}
