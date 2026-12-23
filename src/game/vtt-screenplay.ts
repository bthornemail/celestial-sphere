import type { DominoSphereSnapshot } from "@/game/domino-save";

export type Turn6 = "L" | "R";
export const LRLRLR_SEQUENCE: readonly Turn6[] = ["L", "R", "L", "R", "L", "R"];

export type LrlrFrame = {
  channels: readonly ["L", "R", "L", "R"];
  leftEnergy: number;
  rightEnergy: number;
  pan: number;
  activeGlyph: string;
  formantsHz: readonly [number, number];
  k16: string;
  syndrome: string;
  nonce: string;
  gate: "Y" | "U";
};

/** Fold a 6-step LRLRLR turn sequence onto the 4-slot LRLR stereo/quad frame. */
export function foldLrlr6To4(
  seq6: readonly Turn6[] = LRLRLR_SEQUENCE,
  pan = -0.178,
): LrlrFrame {
  let leftEnergy = 0;
  let rightEnergy = 0;
  for (let i = 0; i < seq6.length; i++) {
    if (seq6[i] === "L") leftEnergy += 1;
    else rightEnergy += 1;
  }
  return {
    channels: ["L", "R", "L", "R"],
    leftEnergy,
    rightEnergy,
    pan,
    activeGlyph: "𒁺 DU (U+1207A) + Ⲁ ALFA",
    formantsHz: [700, 1220],
    k16: "0x426B",
    syndrome: "ver-ge-CUBE[ü]-t-en",
    nonce: "0x7140",
    gate: "U",
  };
}

function fmtVttTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}.000`;
}

/** Serialize rules (stage cue at index 0) + gameplay snapshots (1s per incidence frame). */
export function buildScreenplayVtt(
  snapshots: readonly DominoSphereSnapshot[],
  seedHex: string,
): string {
  const lrlr = foldLrlr6To4();
  const lines: string[] = [
    "WEBVTT - celestial-sphere screenplay (LRLRLR -> LRLR)",
    "",
    "stage-0",
    `${fmtVttTime(0)} --> ${fmtVttTime(1)}`,
    JSON.stringify({
      kind: "STAGE",
      seed: seedHex,
      strobe: "10000168100000000 -> 168100000000 -> 1681 -> 11",
      phaseGate: "(n%4)/2:0 | LOW (00001681n | /0-9/ digit='0') | Quad=U_u(00)",
      yLock: "f(((00,01,10,11))) === f(x) [OK] | Depth=8 | Y-Calls=0",
      lrlr,
    }),
    "",
  ];

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    const idx = i + 1;
    lines.push(
      `cue-${idx}`,
      `${fmtVttTime(idx)} --> ${fmtVttTime(idx + 1)}`,
      JSON.stringify({
        kind: "SCENE",
        index: idx,
        axis: snap.axis,
        domino: `${snap.dominoBack} ${snap.dominoTileCp}`,
        card12: `#${snap.cardIndex12} ${snap.suitPerm} ${snap.joker} (nonce ${snap.trumpNonce})`,
        cubeTier: snap.cubeTier,
        wildcard: `U+${snap.wildcardCp.toString(16).toUpperCase()}`,
        wildcardSwapped: snap.wildcardSwapped,
        lrlrTurn: lrlr.channels[i % 4],
        pan: lrlr.pan,
        k16: lrlr.k16,
      }),
      "",
    );
  }

  return lines.join("\n");
}

/** Attach a screenplay TextTrack onto a shared HTMLMediaElement (e.g. canvas.captureStream()). */
export function attachScreenplayTrack(
  media: HTMLMediaElement,
  vttCues: readonly { id: string; start: number; end: number; text: string }[],
  onCuePayload: (payload: Record<string, unknown>) => void,
): TextTrack {
  const track = media.addTextTrack("metadata", "meridian-screenplay", "en");
  track.mode = "hidden";
  for (const c of vttCues) {
    const cue = new VTTCue(c.start, c.end, c.text);
    cue.id = c.id;
    track.addCue(cue);
  }
  track.addEventListener("cuechange", () => {
    const active = track.activeCues;
    if (!active || active.length === 0) return;
    const first = active[0] as VTTCue;
    try {
      onCuePayload(JSON.parse(first.text) as Record<string, unknown>);
    } catch {
      /* ignore non-JSON cue */
    }
  });
  return track;
}
