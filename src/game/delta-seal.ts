import { deltaLaw, hex16, u16 } from "@/game/kernel";

export type RepSize = 1 | 2 | 3;

export type DeltaSealRound = {
  round: number;
  rep: RepSize;
  repSquare: 1 | 4 | 9;
  nonceIn: number;
  nonceOut: number;
  axisCp: number;
  bodyCp: number;
  carryCp: number;
  glyphs: string;
  compact16: string;
  full24: string;
};

/** Seal one round across U+10100..10102 (3), U+10107..1012F (41), and U+10130..10133 (4 carry). */
export function sealDeltaRound(prevNonce: number, round: number): DeltaSealRound {
  const rep = (((round % 3) + 3) % 3 + 1) as RepSize;
  const repSquare = (rep * rep) as 1 | 4 | 9;
  const nonceIn = u16(prevNonce);
  const nonceOut = deltaLaw(nonceIn ^ repSquare);

  const axisCp = 0x10100 + (nonceOut % 3);
  const bodyCp = 0x10107 + ((nonceOut >>> 2) % 41);
  const carryCp = 0x10130 + ((nonceOut >>> 8) % 4);

  const axisHex = (axisCp & 0xfff).toString(16).toUpperCase();
  const hiHex = (carryCp & 0xfff).toString(16).toUpperCase();
  const bodyHex = (bodyCp & 0xfff).toString(16).toUpperCase();
  const compact16 = `U+0${axisHex}${hiHex}${bodyHex}1681`;
  const full24 = `${compact16}${hex16(nonceOut).padStart(8, "0")}`;

  return {
    round,
    rep,
    repSquare,
    nonceIn,
    nonceOut,
    axisCp,
    bodyCp,
    carryCp,
    glyphs:
      String.fromCodePoint(axisCp) +
      String.fromCodePoint(bodyCp) +
      String.fromCodePoint(carryCp),
    compact16,
    full24,
  };
}

/** Chain N rounds forward, feeding each round's carry + nonceOut into the next tick. */
export function chainDeltaSeals(seed: number, rounds = 6): DeltaSealRound[] {
  const out: DeltaSealRound[] = [];
  let cur = u16(seed);
  for (let r = 0; r < rounds; r++) {
    const sealed = sealDeltaRound(cur, r);
    out.push(sealed);
    cur = u16(sealed.nonceOut ^ (sealed.carryCp & 0xf));
  }
  return out;
}
