import { rat, type Rational } from "./rational.ts";
import { STEP_NAMES, type SpelledPitch, type Step } from "./pitch.ts";
import { keyAlterForStep } from "./staff.ts";

const DURATION_KEYS: Readonly<Record<string, { num: number; den: number; name: string }>> = {
  "1": { num: 1, den: 64, name: "64th" },
  "2": { num: 1, den: 32, name: "32nd" },
  "3": { num: 1, den: 16, name: "16th" },
  "4": { num: 1, den: 8, name: "Eighth" },
  "5": { num: 1, den: 4, name: "Quarter" },
  "6": { num: 1, den: 2, name: "Half" },
  "7": { num: 1, den: 1, name: "Whole" },
};

/** MuseScore-style numeric values, represented as exact whole-note fractions. */
export function entryDurationForKey(key: string): Rational | null {
  const value = DURATION_KEYS[key];
  return value ? rat(value.num, value.den) : null;
}

export function entryDurationName(value: string): string {
  for (const duration of Object.values(DURATION_KEYS)) {
    if (value === duration.num + "/" + duration.den) return duration.name;
  }
  return value;
}

/** Convert an A–G key into an explicitly spelled pitch at the requested octave. */
export function pitchForLetter(
  letter: string,
  octave: number,
  alter?: -1 | 0 | 1,
  keyFifths = 0,
): SpelledPitch | null {
  const step = STEP_NAMES.indexOf(letter.toUpperCase() as (typeof STEP_NAMES)[number]);
  if (
    step < 0 ||
    !Number.isSafeInteger(octave) ||
    octave < -1 ||
    octave > 10 ||
    (alter !== undefined && ![-1, 0, 1].includes(alter))
  ) return null;
  const resolvedAlter = alter ?? keyAlterForStep(keyFifths, step as Step);
  return { step: step as Step, alter: resolvedAlter, octave };
}
