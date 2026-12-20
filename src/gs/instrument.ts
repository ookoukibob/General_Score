import type { FrettedString, StringInstrument } from "./model.ts";
import { parsePitch } from "./pitch.ts";

function strings(spec: ReadonlyArray<readonly [string, string, number]>): FrettedString[] {
  return spec.map(([id, open, fretCount], displayOrder) => ({
    id,
    displayOrder,
    open: parsePitch(open),
    fretCount,
  }));
}

export function guitarStandard(): StringInstrument {
  return {
    id: "guitar-standard",
    name: "六弦 · 标准定弦",
    temperament: { kind: "12tet" },
    strings: strings([
      ["e", "E4", 22],
      ["b", "B3", 22],
      ["g", "G3", 22],
      ["d", "D3", 22],
      ["a", "A2", 22],
      ["E", "E2", 22],
    ]),
  };
}

export function bassStandard(): StringInstrument {
  return {
    id: "bass-standard",
    name: "四弦贝斯 · 标准定弦",
    temperament: { kind: "12tet" },
    strings: strings([
      ["G", "G2", 20],
      ["D", "D2", 20],
      ["A", "A1", 20],
      ["E", "E1", 20],
    ]),
  };
}

/** High G is the bottom line. Pitch order and display order disagree on purpose. */
export function ukuleleReentrant(): StringInstrument {
  return {
    id: "ukulele-reentrant",
    name: "尤克里里 · 高音 G",
    temperament: { kind: "12tet" },
    strings: strings([
      ["A", "A4", 12],
      ["E", "E4", 12],
      ["C", "C4", 12],
      ["G", "G4", 12],
    ]),
  };
}
