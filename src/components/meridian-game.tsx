import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { resumeAudio, setMuted, sfx, unlockAudio } from "@/game/audio";
import { encodeDominoSnapshot, loadDominoSnapshot, saveDominoSnapshot } from "@/game/domino-save";
import {
  approachAz,
  drawScene,
  readPalette,
  spawnBurst,
  stepSparks,
  type Floater,
  type Palette,
  type Spark,
  type Star,
} from "@/game/draw";
import {
  CROSSINGS,
  MAX_FAULTS,
  OCTANTS,
  PERMS,
  STEP_HZ,
  WINDOW,
  bodiesAt,
  clampPerm,
  countLatin,
  defaultSave,
  deltaLaw,
  deriveRules,
  effectiveAz,
  hex16,
  hex8,
  judge,
  latinIndex,
  loadSave,
  octantOf,
  phaseAt,
  turnHint,
  tutulemmaWord,
  u16,
  u8,
  writeSave,
  skyStars,
  type Bit,
  type Elev,
  type Rules,
  type SeedConfig,
} from "@/game/kernel";

type Status = "boot" | "play" | "pause" | "done";

type Sim = {
  cfg: SeedConfig;
  rules: Rules;
  status: Status;
  tick: number;
  moon: number;
  elev: Elev;
  meridian: Bit;
  score: number;
  chain: number;
  faults: number;
  locks: number;
  resolved: boolean[];
  latin: Uint8Array;
  nonce: number;
  lastNote: string;
  outcome: "held" | "collapse" | null;
  acc: number;
  hitstop: number;
  keys: Set<string>;
  nextAz: number;
  azHeld: boolean;
  trauma: number;
  flash: number;
  flashEclipse: boolean;
  sparks: Spark[];
  floaters: Floater[];
  stars: Star[];
  sunDisp: number;
  earthDisp: number;
  moonDisp: number;
  ornament: number;
  scrub: number;
  moonHist: Uint8Array;
  elevHist: Uint8Array;
  merHist: Uint8Array;
  best: number;
  muted: boolean;
  shake: boolean;
  reduced: boolean;
  latinStamp: number;
  wildcardCp: number;
  wildcardSwapped: boolean;
  dirty: boolean;
};

type Hud = ReturnType<typeof snapshot>;

declare global {
  interface Window {
    __meridianTest?: {
      setKeys: (codes: string[]) => void;
      getAzimuth: () => number;
      getStatus: () => string;
      moonScreen: () => { x: number; y: number };
    };
  }
}

function makeSim(): Sim {
  const cfg: SeedConfig = { parallax: 60, meridian: 1, perm3: 0 };
  const rules = deriveRules(cfg);
  const bodies = bodiesAt(rules, 0);
  return {
    cfg,
    rules,
    status: "boot",
    tick: 0,
    moon: 0,
    elev: 0,
    meridian: 1,
    score: 0,
    chain: 0,
    faults: 0,
    locks: 0,
    resolved: Array(CROSSINGS).fill(false),
    latin: new Uint8Array(256),
    nonce: 0,
    lastNote: "",
    outcome: null,
    acc: 0,
    hitstop: 0,
    keys: new Set(),
    nextAz: 0,
    azHeld: false,
    trauma: 0,
    flash: 0,
    flashEclipse: false,
    sparks: [],
    floaters: [],
    stars: skyStars(rules.seed),
    sunDisp: bodies.sun,
    earthDisp: bodies.earth,
    moonDisp: 0,
    ornament: 0,
    scrub: 0,
    moonHist: new Uint8Array(640),
    elevHist: new Uint8Array(640),
    merHist: new Uint8Array(640),
    best: 0,
    muted: false,
    shake: true,
    reduced: false,
    latinStamp: 0,
    wildcardCp: 0x10137,
    wildcardSwapped: false,
    dirty: true,
  };
}

function snapshot(sim: Sim) {
  const tick = sim.status === "done" ? sim.scrub : sim.tick;
  const phase = phaseAt(sim.rules, sim.status === "boot" ? 0 : tick);
  const cross = sim.rules.crossings[phase.index];
  const moon = sim.status === "done" ? sim.moonHist[tick] || 0 : sim.moon;
  const elev = (sim.status === "done" ? sim.elevHist[tick] || 0 : sim.elev) as Elev;
  const meridian = (sim.status === "done" ? sim.merHist[tick] || 0 : sim.meridian) as Bit;
  const bodies = bodiesAt(sim.rules, sim.status === "boot" ? 0 : tick);
  const live = judge(sim.elev, sim.moon, sim.meridian, cross);
  const armed = sim.status === "play" && (phase.name === "arming" || phase.name === "open");
  return {
    status: sim.status,
    score: sim.score,
    best: sim.best,
    chain: sim.chain,
    faults: sim.faults,
    locks: sim.locks,
    moon: sim.moon,
    elev: sim.elev,
    meridian: sim.meridian,
    phase: phase.name,
    octant: OCTANTS[cross.requiredOctant],
    targetOctant: cross.requiredOctant,
    targetMeridian: cross.requiredMeridian,
    targetAz: cross.requiredAz,
    tick,
    endTick: sim.rules.endTick,
    seed: sim.rules.seed,
    word: sim.rules.word,
    sunStep: sim.rules.sunStep * sim.rules.sunSign,
    earthStep: sim.rules.earthStep * sim.rules.earthSign,
    perm3: sim.cfg.perm3,
    parallax: sim.cfg.parallax,
    sun: bodies.sun,
    earth: bodies.earth,
    shownMoon: moon,
    shownElev: elev,
    shownMeridian: meridian,
    opening: sim.cfg.meridian as Bit,
    fold: tutulemmaWord(bodies.sun, bodies.earth, effectiveAz(sim.elev, sim.moon), sim.meridian),
    outcome: sim.outcome,
    latinStamp: sim.latinStamp,
    filled: countLatin(sim.latin),
    muted: sim.muted,
    shake: sim.shake,
    lastNote: sim.lastNote,
    ready: armed && live.hit,
    readyBand: live.band,
    readyBase: live.base,
    hint: turnHint(sim.moon, sim.elev, cross),
    scrub: sim.scrub,
  };
}

function persist(sim: Sim) {
  writeSave({
    version: 1,
    best: sim.best,
    parallax: sim.cfg.parallax,
    perm3: sim.cfg.perm3,
    meridian: sim.cfg.meridian,
    muted: sim.muted,
    shake: sim.shake,
  });
}

function rebuild(sim: Sim) {
  sim.cfg.perm3 = clampPerm(sim.cfg.perm3);
  sim.cfg.parallax = u16(sim.cfg.parallax) & 255;
  sim.rules = deriveRules(sim.cfg);
  sim.stars = skyStars(sim.rules.seed);
  sim.meridian = sim.cfg.meridian;
  sim.dirty = true;
}

function resetRun(sim: Sim) {
  sim.tick = 0;
  sim.moon = 0;
  sim.elev = 0;
  sim.meridian = sim.cfg.meridian;
  sim.score = 0;
  sim.chain = 0;
  sim.faults = 0;
  sim.locks = 0;
  sim.resolved = Array(CROSSINGS).fill(false);
  sim.latin = new Uint8Array(256);
  sim.nonce = 0;
  sim.lastNote = "The sphere is winding.";
  sim.outcome = null;
  sim.acc = 0;
  sim.hitstop = 0;
  sim.latinStamp++;
  sim.moonHist.fill(0);
  sim.elevHist.fill(0);
  sim.merHist.fill(0);
  sim.moonHist[0] = 0;
  sim.elevHist[0] = 0;
  sim.merHist[0] = sim.meridian;
  sim.scrub = 0;
  const b = bodiesAt(sim.rules, 0);
  sim.sunDisp = b.sun;
  sim.earthDisp = b.earth;
  sim.moonDisp = 0;
  sim.dirty = true;
}

function finish(sim: Sim, outcome: "held" | "collapse") {
  if (sim.status === "done") return;
  if (outcome === "held" && sim.faults === 0 && sim.locks === CROSSINGS) {
    sim.score += 2000;
    sim.floaters.push({ text: "+2000 clear", x: 0, y: 12, life: 1.3, max: 1.3 });
  }
  sim.status = "done";
  sim.outcome = outcome;
  sim.scrub = sim.tick;
  if (sim.score > sim.best) sim.best = sim.score;
  persist(sim);
  if (outcome === "held") sfx.win();
  else sfx.lose();
  sim.dirty = true;
}

function resolveCrossing(sim: Sim, index: number) {
  const cross = sim.rules.crossings[index];
  const v = judge(sim.elev, sim.moon, sim.meridian, cross);
  sim.hitstop = 0.08;
  sim.resolved[index] = true;
  if (v.hit) {
    const pts = v.base * (sim.chain + 1);
    sim.score += pts;
    sim.chain += 1;
    sim.locks += 1;
    sim.lastNote = `${v.band} lock`;
    const b = bodiesAt(sim.rules, sim.tick);
    const cell = latinIndex(b.sun, b.earth);
    if (!cell.diagonal) sim.latin[cell.row * 16 + cell.col] = 1;
    sim.flash = 1;
    sim.flashEclipse = false;
    sim.trauma = Math.min(1, sim.trauma + 0.45);
    spawnBurst(sim.sparks, false);
    sim.floaters.push({ text: `+${pts}`, x: 0, y: -6, life: 0.9, max: 0.9 });
    sfx.lock();
  } else {
    sim.chain = 0;
    sim.faults += 1;
    sim.lastNote = "crossing lost";
    if (sim.nonce < 16) {
      sim.latin[sim.nonce * 16 + sim.nonce] = 2;
      sim.nonce += 1;
    }
    sim.flash = 1;
    sim.flashEclipse = true;
    sim.trauma = Math.min(1, sim.trauma + 0.65);
    spawnBurst(sim.sparks, true);
    sim.floaters.push({ text: "miss", x: 0, y: -6, life: 0.8, max: 0.8 });
    sfx.miss();
  }
  sim.latinStamp++;
}

function stepSim(sim: Sim) {
  if (sim.status !== "play") return;
  if (sim.tick >= sim.rules.endTick) {
    finish(sim, sim.faults >= MAX_FAULTS ? "collapse" : "held");
    return;
  }
  const prev = sim.tick;
  sim.tick = prev + 1;
  const t = sim.tick;
  if (t < sim.moonHist.length) {
    sim.moonHist[t] = sim.moon;
    sim.elevHist[t] = sim.elev;
    sim.merHist[t] = sim.meridian;
  }
  const before = phaseAt(sim.rules, prev).name;
  const after = phaseAt(sim.rules, sim.tick).name;
  if (after === "arming" && before !== "arming") sfx.arm();
  if (after === "open" && before !== "open") sfx.open();
  for (let i = 0; i < sim.rules.crossings.length; i++) {
    const c = sim.rules.crossings[i];
    if (!sim.resolved[i] && prev < c.closeTick && sim.tick >= c.closeTick) resolveCrossing(sim, i);
  }
  if (sim.faults >= MAX_FAULTS) finish(sim, "collapse");
  else if (sim.tick >= sim.rules.endTick) finish(sim, "held");
  sim.dirty = true;
}

function steer(sim: Sim, now: number) {
  if (sim.status !== "play" || sim.hitstop > 0) {
    sim.azHeld = false;
    return;
  }
  const left = sim.keys.has("ArrowLeft") || sim.keys.has("KeyA") || sim.keys.has("Left");
  const right = sim.keys.has("ArrowRight") || sim.keys.has("KeyD") || sim.keys.has("Right");
  const dir = left === right ? 0 : left ? -1 : 1;
  if (dir === 0 || sim.elev === 2) {
    sim.azHeld = false;
    return;
  }
  if (!sim.azHeld || now >= sim.nextAz) {
    sim.moon = u8(sim.moon + dir * 8);
    sim.nextAz = now + 80;
    sim.azHeld = true;
    sim.dirty = true;
  }
}

function paintLatin(canvas: HTMLCanvasElement, latin: Uint8Array, palette: Palette) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const css = 176;
  canvas.width = Math.floor(css * dpr);
  canvas.height = Math.floor(css * dpr);
  canvas.style.width = `${css}px`;
  canvas.style.height = `${css}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, css, css);
  const cell = css / 16;
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 16; c++) {
      const v = latin[r * 16 + c];
      const diag = r === c;
      ctx.fillStyle = v === 1 ? palette.brass : v === 2 ? palette.eclipse : diag ? palette.line : "transparent";
      ctx.strokeStyle = palette.line;
      ctx.lineWidth = 1;
      const x = c * cell + 0.5;
      const y = r * cell + 0.5;
      ctx.strokeRect(x, y, cell - 1, cell - 1);
      if (v !== 0 || diag) ctx.fillRect(x, y, cell - 1, cell - 1);
    }
  }
}

function bootHud(): Hud {
  return snapshot(makeSim());
}

export function MeridianGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const latinRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim | null>(null);
  const [hud, setHud] = useState<Hud>(bootHud);

  useEffect(() => {
    const sim = makeSim();
    const save = loadSave();
    sim.best = save.best;
    sim.cfg.parallax = save.parallax;
    sim.cfg.perm3 = save.perm3;
    sim.cfg.meridian = save.meridian;
    sim.muted = save.muted;
    sim.shake = save.shake;
    sim.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rebuild(sim);
    sim.meridian = sim.cfg.meridian;
    simRef.current = sim;
    setMuted(sim.muted);
    setHud(snapshot(sim));

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input")) return;
      const s = simRef.current;
      if (!s) return;
      if (e.code === "Escape") {
        if (s.status === "play") s.status = "pause";
        else if (s.status === "pause") s.status = "play";
        s.dirty = true;
        return;
      }
      if (target?.closest("button") && (e.code === "Space" || e.code === "Enter")) return;
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "ArrowDown" || e.code === "ArrowLeft" || e.code === "ArrowRight") {
        e.preventDefault();
      }
      if (e.repeat) {
        s.keys.add(e.code);
        return;
      }
      s.keys.add(e.code);
      if (s.status !== "play") return;
      if (e.code === "Space" || e.code === "KeyM") {
        s.meridian = s.meridian === 1 ? 0 : 1;
        sfx.flip();
        s.dirty = true;
      } else if (e.code === "ArrowUp" || e.code === "KeyW") {
        const next = Math.min(2, s.elev + 1) as Elev;
        s.elev = next;
        if (next === 2) s.moon = 0;
        s.dirty = true;
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        s.elev = Math.max(0, s.elev - 1) as Elev;
        s.dirty = true;
      } else if (e.code === "BracketLeft") {
        s.wildcardCp = s.wildcardCp <= 0x10137 ? 0x1013f : s.wildcardCp - 1;
        s.dirty = true;
      } else if (e.code === "BracketRight") {
        s.wildcardCp = s.wildcardCp >= 0x1013f ? 0x10137 : s.wildcardCp + 1;
        s.dirty = true;
      } else if (e.code === "KeyX") {
        s.wildcardSwapped = !s.wildcardSwapped;
        s.dirty = true;
      } else if (e.code === "KeyK") {
        const snap = encodeDominoSnapshot({
          tick: s.tick,
          moon: s.moon,
          elev: s.elev,
          meridian: s.meridian,
          wildcardCp: s.wildcardCp,
          wildcardSwapped: s.wildcardSwapped,
        });
        saveDominoSnapshot(snap);
        s.lastNote = `${snap.dominoBack} ${snap.dominoTileCp} · ${snap.suitPerm} ${snap.joker} · ${snap.cubeTier}`;
        s.dirty = true;
      } else if (e.code === "KeyL") {
        const snap = loadDominoSnapshot();
        if (snap) {
          s.tick = snap.tick;
          s.moon = snap.moon;
          s.elev = snap.elev;
          s.meridian = snap.meridian;
          s.wildcardCp = snap.wildcardCp;
          s.wildcardSwapped = snap.wildcardSwapped;
          s.lastNote = `restored ${snap.dominoBack} ${snap.cubeTier} #${snap.cardIndex12}`;
          s.dirty = true;
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => simRef.current?.keys.delete(e.code);
    const clear = () => simRef.current?.keys.clear();
    const onVis = () => {
      if (document.visibilityState === "visible") resumeAudio();
      clear();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", onVis);

    window.__meridianTest = {
      setKeys(codes: string[]) {
        const s = simRef.current;
        if (!s) return;
        s.keys = new Set(codes);
      },
      getAzimuth() {
        return simRef.current?.moon ?? 0;
      },
      getStatus() {
        return simRef.current?.status ?? "boot";
      },
      moonScreen() {
        const s = simRef.current;
        const az = s ? effectiveAz(s.elev, s.moon) : 0;
        const a = -Math.PI / 2 + (az / 256) * Math.PI * 2;
        return { x: Math.cos(a), y: Math.sin(a) };
      },
    };

    let last = performance.now();
    let raf = 0;
    const palette = readPalette();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const s = simRef.current;
      if (!s) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      steer(s, now);
      if (s.hitstop > 0) {
        s.hitstop -= dt;
        s.acc = 0;
      } else if (s.status === "play") {
        s.acc += dt;
        let guard = 0;
        const step = 1 / STEP_HZ;
        while (s.acc >= step && guard++ < 5) {
          s.acc -= step;
          stepSim(s);
        }
      }
      s.ornament += dt;
      s.trauma = Math.max(0, s.trauma - dt * 1.35);
      s.flash = Math.max(0, s.flash - dt * 1.5);
      stepSparks(s.sparks, s.floaters, dt);

      const viewTick =
        s.status === "boot" ? Math.floor(s.ornament * 8) % Math.max(1, s.rules.endTick) : s.status === "done" ? s.scrub : s.tick;
      const bodies = bodiesAt(s.rules, viewTick);
      const phase = phaseAt(s.rules, viewTick);
      const cross = s.rules.crossings[phase.index];
      const elev = (s.status === "done" ? s.elevHist[viewTick] || 0 : s.status === "boot" ? 0 : s.elev) as Elev;
      const moonRaw = s.status === "done" ? s.moonHist[viewTick] || 0 : s.status === "boot" ? u8(viewTick * 3) : s.moon;
      const meridian = (s.status === "done" ? s.merHist[viewTick] || 0 : s.status === "boot" ? s.cfg.meridian : s.meridian) as Bit;
      const moonAz = effectiveAz(elev, moonRaw);
      const k = s.reduced ? 40 : 12;
      s.sunDisp = approachAz(s.sunDisp, bodies.sun, dt, k);
      s.earthDisp = approachAz(s.earthDisp, bodies.earth, dt, k);
      s.moonDisp = approachAz(s.moonDisp, moonAz, dt, s.reduced ? 40 : 16);

      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (canvas && wrap) {
        const rect = wrap.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const bw = Math.max(2, Math.floor(rect.width * dpr));
        const bh = Math.max(2, Math.floor(rect.height * dpr));
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
        const ctx = canvas.getContext("2d");
        if (ctx && rect.width > 2 && rect.height > 2) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const windowLeft = phase.name === "open" ? Math.max(0, (cross.closeTick - viewTick) / WINDOW) : 1;
          drawScene(
            ctx,
            {
              w: rect.width,
              h: rect.height,
              time: s.ornament,
              reduced: s.reduced,
              sun: bodies.sun,
              earth: bodies.earth,
              moon: moonAz,
              elev,
              meridian,
              tick: viewTick,
              endTick: s.rules.endTick,
              phase: phase.name,
              targetOctant: cross.requiredOctant,
              targetAz: cross.requiredAz,
              windowLeft,
              flash: s.flash,
              flashEclipse: s.flashEclipse,
              trauma: s.trauma,
              shake: s.shake,
              stars: s.stars,
              sparks: s.sparks,
              floaters: s.floaters,
              palette,
              wildcardCp: s.wildcardCp,
              wildcardSwapped: s.wildcardSwapped,
            },
            { sun: s.sunDisp, earth: s.earthDisp, moon: s.moonDisp },
          );
        }
      }
      if (s.dirty) {
        s.dirty = false;
        setHud(snapshot(s));
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVis);
      if (window.__meridianTest) delete window.__meridianTest;
    };
  }, []);

  useEffect(() => {
    const canvas = latinRef.current;
    const sim = simRef.current;
    if (!canvas || !sim) return;
    paintLatin(canvas, sim.latin, readPalette());
  }, [hud.latinStamp]);

  const start = () => {
    const s = simRef.current;
    if (!s) return;
    unlockAudio();
    setMuted(s.muted);
    rebuild(s);
    resetRun(s);
    s.status = "play";
    s.dirty = true;
    setHud(snapshot(s));
  };

  const retune = (partial: Partial<SeedConfig>) => {
    const s = simRef.current;
    if (!s || (s.status !== "boot" && s.status !== "done")) return;
    if (partial.parallax !== undefined) s.cfg.parallax = partial.parallax;
    if (partial.perm3 !== undefined) s.cfg.perm3 = partial.perm3;
    if (partial.meridian !== undefined) s.cfg.meridian = partial.meridian;
    s.status = "boot";
    s.outcome = null;
    rebuild(s);
    persist(s);
    setHud(snapshot(s));
  };

  const setElev = (elev: Elev) => {
    const s = simRef.current;
    if (!s || s.status !== "play") return;
    s.elev = elev;
    if (elev === 2) s.moon = 0;
    s.dirty = true;
    setHud(snapshot(s));
  };

  const flip = () => {
    const s = simRef.current;
    if (!s || s.status !== "play") return;
    unlockAudio();
    s.meridian = s.meridian === 1 ? 0 : 1;
    sfx.flip();
    s.dirty = true;
    setHud(snapshot(s));
  };

  const scrubTo = (tick: number) => {
    const s = simRef.current;
    if (!s || s.status !== "done") return;
    s.scrub = Math.max(0, Math.min(s.rules.endTick, tick | 0));
    s.dirty = true;
    setHud(snapshot(s));
  };

  const hold = (code: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      const s = simRef.current;
      if (!s) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      s.keys.add(code);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      simRef.current?.keys.delete(code);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    },
    onPointerCancel: () => simRef.current?.keys.delete(code),
  });

  const playing = hud.status === "play";
  const gateWrong = playing && (hud.phase === "arming" || hud.phase === "open") && hud.meridian !== hud.targetMeridian;
  const coach =
    hud.status === "pause"
      ? "Clock held."
      : hud.status === "play"
        ? hud.phase === "wind"
          ? "The sphere is winding. Six crossings."
          : hud.phase === "open" && hud.ready
            ? `Ready ${hud.readyBand} · ${hud.readyBase * (hud.chain + 1)}`
            : hud.phase === "arming" || hud.phase === "open"
              ? hud.hint
              : hud.lastNote || "Between crossings."
        : "";

  return (
    <main className="mx-auto flex h-dvh max-w-6xl flex-col px-4 pt-3">
      <header className="flex shrink-0 items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs tracking-widest text-brass">CELESTIAL LOCK</p>
          <h1 className="font-sans text-4xl leading-none text-fg">Meridian</h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-right">
            <p className="font-mono text-xs text-muted">SCORE</p>
            <p className="font-mono text-lg leading-none text-fg">{hud.score}</p>
          </div>
          <IconButton
            label={hud.muted ? "Unmute" : "Mute"}
            pressed={hud.muted}
            onClick={() => {
              const s = simRef.current;
              if (!s) return;
              unlockAudio();
              s.muted = !s.muted;
              setMuted(s.muted);
              persist(s);
              setHud(snapshot(s));
            }}
          >
            {hud.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </IconButton>
          <button
            type="button"
            aria-pressed={!hud.shake}
            aria-label={hud.shake ? "Disable screen shake" : "Enable screen shake"}
            onClick={() => {
              const s = simRef.current;
              if (!s) return;
              s.shake = !s.shake;
              persist(s);
              setHud(snapshot(s));
            }}
            className="h-11 rounded-lg border border-line bg-surface px-3 font-mono text-xs text-fg"
          >
            {hud.shake ? "SHAKE" : "STILL"}
          </button>
          {playing || hud.status === "pause" ? (
            <button
              type="button"
              className="h-11 rounded-lg border border-line bg-surface px-3 font-mono text-xs tracking-wide text-fg"
              onClick={() => {
                const s = simRef.current;
                if (!s) return;
                s.status = s.status === "play" ? "pause" : "play";
                s.keys.clear();
                setHud(snapshot(s));
              }}
            >
              {hud.status === "pause" ? "RESUME" : "PAUSE"}
            </button>
          ) : null}
        </div>
      </header>

      <p className="mt-2 shrink-0 font-mono text-xs text-muted lg:hidden">
        LENS 0x{hex8(hud.moon)} · {["HORIZON", "MID", "POLE"][hud.elev]} · {hud.meridian ? "ZENITH" : "NADIR"} · FAULTS {hud.faults}/{MAX_FAULTS}
      </p>

      <div className="mt-3 grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-4">
        <section className="flex min-h-0 flex-col">
          <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-line bg-bg">
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" aria-hidden />
            {playing || hud.status === "pause" ? (
              <p
                className={`pointer-events-none absolute inset-x-3 bottom-3 rounded-md bg-bg/85 px-3 py-2 text-center font-sans text-xl leading-tight ${hud.ready ? "text-brass" : "text-fg"}`}
                aria-live="polite"
              >
                {coach}
              </p>
            ) : null}
          </div>

          {playing || hud.status === "pause" ? null : (
            <div className="shrink-0 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 font-sans text-lg leading-tight text-fg">
                  {hud.outcome === "held"
                    ? `Sphere held · ${hud.score}. Best ${hud.best}.`
                    : hud.outcome === "collapse"
                      ? `Sphere collapsed · ${hud.score}. Best ${hud.best}.`
                      : "Park the lens in the lit octant before the shutter closes."}
                </p>
                <button type="button" className="h-12 shrink-0 rounded-lg bg-brass px-4 font-mono text-sm tracking-wide text-bg" onClick={start}>
                  {hud.outcome ? "HOLD THIS SEED" : "HOLD THE GATE"}
                </button>
                {hud.outcome ? (
                  <button
                    type="button"
                    className="h-12 shrink-0 rounded-lg border border-line px-3 font-mono text-xs tracking-wide text-fg"
                    onClick={() => retune({ parallax: deltaLaw((hud.parallax + 1) * 17) & 255 })}
                  >
                    NEXT HARMONIC
                  </button>
                ) : null}
              </div>
              {hud.status === "done" ? (
                <label className="mt-2 block font-mono text-xs text-muted">
                  Replay the clock · tick {hud.scrub}
                  <input
                    className="mt-1 block w-full"
                    type="range"
                    min={0}
                    max={hud.endTick}
                    value={hud.scrub}
                    onChange={(e) => scrubTo(Number(e.target.value))}
                  />
                </label>
              ) : null}
              <details className="mt-2 lg:hidden">
                <summary className="font-mono text-xs tracking-widest text-brass">TUNE THE SEED</summary>
                <SeedReadout hud={hud} locked={false} onTune={retune} />
              </details>
            </div>
          )}

          <div className="dock grid shrink-0 grid-cols-3 gap-2 py-3 sm:grid-cols-6">
            <Ctrl disabled={!playing} {...hold("Left")}>
              Lens −
            </Ctrl>
            <Ctrl disabled={!playing} {...hold("Right")}>
              Lens +
            </Ctrl>
            <Ctrl disabled={!playing} pressed={hud.elev === 0} onClick={() => setElev(0)}>
              Horizon
            </Ctrl>
            <Ctrl disabled={!playing} pressed={hud.elev === 1} onClick={() => setElev(1)}>
              Mid
            </Ctrl>
            <Ctrl disabled={!playing} pressed={hud.elev === 2} onClick={() => setElev(2)}>
              Pole
            </Ctrl>
            <Ctrl disabled={!playing} pressed={hud.meridian === 1} alert={gateWrong} onClick={flip}>
              {hud.meridian ? "Zenith" : "Nadir"}
            </Ctrl>
          </div>
          <p className="hidden shrink-0 pb-2 text-center font-mono text-xs text-muted sm:block">
            A / D sweep the lens · W / S change latitude · M flips the meridian · left is counterclockwise
          </p>
        </section>

        <aside className="hidden min-h-0 flex-col gap-4 overflow-y-auto pb-4 lg:flex">
          {hud.status === "play" || hud.status === "pause" ? <Readout hud={hud} /> : <BootCard hud={hud} onTune={retune} />}
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <p className="font-mono text-xs tracking-widest text-muted">LATIN 240</p>
              <p className="font-mono text-xs text-fg">
                {hud.filled} filled · {hud.faults} nonce
              </p>
            </div>
            <canvas ref={latinRef} className="rounded-md border border-line" aria-hidden />
            <p className="mt-2 font-sans text-sm leading-snug text-muted">
              Active cells take a lock. The diagonal sixteen are system nonces — a miss burns one.
            </p>
          </div>
          {playing || hud.status === "pause" ? <SeedReadout hud={hud} locked onTune={retune} /> : null}
        </aside>
      </div>
    </main>
  );
}

function BootCard({ hud, onTune }: { hud: Hud; onTune: (partial: Partial<SeedConfig>) => void }) {
  const held = hud.outcome === "held";
  const collapsed = hud.outcome === "collapse";
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="font-sans text-3xl leading-none text-fg">
          {held ? "Sphere held" : collapsed ? "Sphere collapsed" : "Hold the gate"}
        </h2>
        <p className="mt-2 font-sans text-lg leading-snug text-muted">
          {held || collapsed
            ? `Score ${hud.score}. Best ${hud.best}.`
            : "When an octant lights, park the moon lens there and set the meridian before the shutter closes."}
        </p>
      </div>
      <ul className="flex flex-col gap-1 font-sans text-base leading-snug text-fg">
        <li>Horizon locks the whole octant.</li>
        <li>Mid pays more if you sit on the notch.</li>
        <li>Pole collapses azimuth to north, and only a north window will take it.</li>
      </ul>
      <SeedReadout hud={hud} locked={false} onTune={onTune} />
    </div>
  );
}

function Readout({ hud }: { hud: Hud }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end justify-between">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted">CHAIN</p>
          <p className="font-mono text-2xl leading-none text-fg">{hud.chain}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-xs tracking-widest text-muted">BEST</p>
          <p className="font-mono text-2xl leading-none text-brass">{hud.best}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat k="LENS" v={`0x${hex8(hud.moon)} ${OCTANTS[octantOf(hud.moon)]}`} />
        <Stat k="LATITUDE" v={["HORIZON", "MID", "POLE"][hud.elev]} />
        <Stat k="GATE" v={hud.meridian ? "ZENITH" : "NADIR"} />
        <Stat k="ASKED" v={`${hud.octant} · ${hud.targetMeridian ? "ZENITH" : "NADIR"}`} />
      </div>
      <div className="flex gap-1" aria-label={`${hud.faults} of ${MAX_FAULTS} faults`}>
        {Array.from({ length: MAX_FAULTS }, (_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${i < hud.faults ? "bg-eclipse" : "bg-line"}`} />
        ))}
      </div>
      <p className="font-mono text-xs leading-relaxed text-muted">
        SUN 0x{hex8(hud.sun)} · EARTH 0x{hex8(hud.earth)} · FOLD 0x{hex8(hud.fold)}
        <br />
        TICK {hud.tick.toString(16).toUpperCase().padStart(3, "0")} / {hud.endTick.toString(16).toUpperCase()}
      </p>
    </div>
  );
}

function SeedReadout({
  hud,
  locked,
  onTune,
}: {
  hud: Hud;
  locked: boolean;
  onTune: (partial: Partial<SeedConfig>) => void;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="font-mono text-xs tracking-widest text-muted">{locked ? "SEED LOCKED" : "SEED"}</p>
      <p className="font-mono text-sm text-fg">
        0x{hex16(hud.seed)} · state {hud.word.toString().padStart(2, "0")} / 11
      </p>
      <p className="font-mono text-xs text-muted">
        sun {hud.sunStep > 0 ? "+" : ""}
        {hud.sunStep} · earth {hud.earthStep > 0 ? "+" : ""}
        {hud.earthStep} · law rotl1 XOR rotl3 XOR rotr2 XOR 0x001D
      </p>
      <label className="font-mono text-xs text-muted">
        Parallax {hud.parallax}
        <input
          className="mt-1 block w-full"
          type="range"
          min={0}
          max={255}
          disabled={locked}
          value={hud.parallax}
          onChange={(e) => onTune({ parallax: Number(e.target.value) })}
        />
      </label>
      <div className="grid grid-cols-6 gap-1">
        {PERMS.map((name, i) => (
          <button
            key={name}
            type="button"
            disabled={locked}
            aria-pressed={hud.perm3 === i}
            title={name}
            className={`h-11 rounded-md border font-mono text-xs ${hud.perm3 === i ? "border-brass text-brass" : "border-line text-muted"} disabled:opacity-40`}
            onClick={() => onTune({ perm3: i })}
          >
            {i}
          </button>
        ))}
      </div>
      <p className="font-sans text-sm text-muted">{PERMS[hud.perm3]}</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={locked}
          aria-pressed={hud.opening === 0}
          className={`h-11 rounded-md border font-mono text-xs disabled:opacity-40 ${hud.opening === 0 ? "border-brass text-brass" : "border-line text-fg"}`}
          onClick={() => onTune({ meridian: 0 })}
        >
          OPEN NADIR
        </button>
        <button
          type="button"
          disabled={locked}
          aria-pressed={hud.opening === 1}
          className={`h-11 rounded-md border font-mono text-xs disabled:opacity-40 ${hud.opening === 1 ? "border-brass text-brass" : "border-line text-fg"}`}
          onClick={() => onTune({ meridian: 1 })}
        >
          OPEN ZENITH
        </button>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-2 py-2">
      <p className="font-mono text-xs text-muted">{k}</p>
      <p className="font-mono text-sm text-fg">{v}</p>
    </div>
  );
}

function IconButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className="grid h-11 w-11 place-items-center rounded-lg border border-line bg-surface text-fg"
    >
      {children}
    </button>
  );
}

function Ctrl({
  children,
  disabled,
  pressed,
  alert,
  onClick,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
}: {
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  alert?: boolean;
  onClick?: () => void;
  onPointerDown?: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel?: (e: PointerEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={`h-12 rounded-lg border font-mono text-xs tracking-wide disabled:opacity-40 ${
        alert ? "border-eclipse text-eclipse" : pressed ? "border-brass text-brass" : "border-line text-fg"
      } bg-surface`}
    >
      {children}
    </button>
  );
}
