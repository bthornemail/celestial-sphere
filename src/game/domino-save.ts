import { octantOf, u8, type Bit, type Elev } from "@/game/kernel";

export const DOMINO_SAVE_KEY = "meridian-domino-sphere-v1";

const SUIT_PERMS_6 = [
  "♦·♣·♠",
  "♦·♠·♣",
  "♣·♦·♠",
  "♣·♠·♦",
  "♠·♦·♣",
  "♠·♣·♦",
] as const;

const CUBE_TIERS = ["horizon", "mid", "pole"] as const;

export type DominoSphereSnapshot = {
  version: 1;
  tick: number;
  moon: number;
  elev: Elev;
  meridian: Bit;
  axis: "vertical" | "horizontal";
  dominoBack: "🁢" | "🀰";
  dominoTileCp: string;
  cardIndex12: number;
  suitPerm: string;
  joker: "☺" | "☻";
  trumpNonce: "♥";
  cubeTier: "horizon" | "mid" | "pole";
  wildcardCp: number;
  wildcardSwapped: boolean;
};

export function encodeDominoSnapshot(state: {
  tick: number;
  moon: number;
  elev: Elev;
  meridian: Bit;
  wildcardCp: number;
  wildcardSwapped: boolean;
}): DominoSphereSnapshot {
  const moon = u8(state.moon);
  const oct = octantOf(moon);
  const vertical = state.meridian === 1;
  const dominoBack = vertical ? "🁢" : "🀰";
  const tileBase = vertical ? 0x1f063 : 0x1f031;
  const tileOffset = moon % 49;
  const dominoTileCp = "U+" + (tileBase + tileOffset).toString(16).toUpperCase();

  const cardIndex12 = (oct * 2 + state.meridian) % 12;
  const suitPerm = SUIT_PERMS_6[cardIndex12 % 6];
  const joker = cardIndex12 < 6 ? "☺" : "☻";

  return {
    version: 1,
    tick: state.tick,
    moon,
    elev: state.elev,
    meridian: state.meridian,
    axis: vertical ? "vertical" : "horizontal",
    dominoBack,
    dominoTileCp,
    cardIndex12,
    suitPerm,
    joker,
    trumpNonce: "♥",
    cubeTier: CUBE_TIERS[state.elev],
    wildcardCp: state.wildcardCp,
    wildcardSwapped: state.wildcardSwapped,
  };
}

export function saveDominoSnapshot(snap: DominoSphereSnapshot): void {
  try {
    localStorage.setItem(DOMINO_SAVE_KEY, JSON.stringify(snap));
  } catch {
    /* private mode */
  }
}

export function loadDominoSnapshot(): DominoSphereSnapshot | null {
  try {
    const raw = localStorage.getItem(DOMINO_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DominoSphereSnapshot>;
    if (parsed.version !== 1) return null;
    return parsed as DominoSphereSnapshot;
  } catch {
    return null;
  }
}
