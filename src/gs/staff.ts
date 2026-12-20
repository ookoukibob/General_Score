import type { Clef, KeySignature } from "./model.ts";
import type { SpelledPitch, Step } from "./pitch.ts";

const SHARP_ORDER: readonly Step[] = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER: readonly Step[] = [6, 2, 5, 1, 4, 0, 3];

export function keyAlterForStep(fifths: number, step: Step): number {
  if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) return 0;
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}

export type PrintedAccidental = "sharp" | "flat" | "natural" | "double-sharp" | "double-flat";

/** Accidental the staff must print so the spelling is audible. Null means the key already says it. */
export function printedAccidental(
  pitch: SpelledPitch,
  fifths: number,
): PrintedAccidental | null {
  const inKey = keyAlterForStep(fifths, pitch.step);
  if (pitch.alter === inKey) return null;
  if (pitch.alter === 0) return "natural";
  if (pitch.alter === 1) return "sharp";
  if (pitch.alter === -1) return "flat";
  if (pitch.alter === 2) return "double-sharp";
  if (pitch.alter === -2) return "double-flat";
  return null;
}

/**
 * Diatonic steps above the bottom staff line, supporting movable G/F/C clefs.
 * The clef sign identifies G4, F3, or middle C4 on the selected clef line.
 */
export function staffSteps(pitch: SpelledPitch, clef: Clef): number {
  const anchor =
    clef.sign === "G"
      ? { octave: 4, step: 4 as Step }
      : clef.sign === "F"
        ? { octave: 3, step: 3 as Step }
        : { octave: 4, step: 0 as Step };
  const anchorPosition = anchor.octave * 7 + anchor.step;
  const bottomPosition = anchorPosition - 2 * (clef.line - 1);
  return pitch.octave * 7 + pitch.step - bottomPosition;
}

export function keySignatureAccidentals(key: KeySignature): { step: Step; alter: number }[] {
  const order = key.fifths >= 0 ? SHARP_ORDER : FLAT_ORDER;
  const count = Math.abs(Math.max(-7, Math.min(7, key.fifths)));
  const alter = key.fifths >= 0 ? 1 : -1;
  return order.slice(0, count).map((step) => ({ step, alter }));
}