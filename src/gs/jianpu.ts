import type { JianpuDirective, JianpuPolicy, KeySignature } from "./model.ts";
import {
  formatPitchClass,
  majorTonic,
  midiOf,
  minorTonic,
  type SpelledPitch,
} from "./pitch.ts";

const MAJOR_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;

export type JianpuGlyph = {
  /** 0 is a rest. 1–7 are scale degrees. */
  degree: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Accidental relative to the policy's major scale, not to the staff signature. */
  alter: number;
  /** Positive prints dots above. The reference octave of degree 1 prints none. */
  octaveShift: number;
};

export function jianpuTonic(
  key: KeySignature,
  policy: JianpuPolicy,
): { step: SpelledPitch["step"]; alter: number } {
  if (policy.kind === "fixed-do") return { step: policy.tonic.step, alter: policy.tonic.alter };
  if (policy.kind === "movable-do-major" || key.mode === "major") return majorTonic(key.fifths);
  return minorTonic(key.fifths);
}

export function jianpuLabel(key: KeySignature, directive: JianpuDirective): string {
  const tonic = jianpuTonic(key, directive.policy);
  return `1=${formatPitchClass(tonic)}`;
}

export function jianpuGlyph(
  pitch: SpelledPitch,
  key: KeySignature,
  directive: JianpuDirective,
): JianpuGlyph {
  const tonic = jianpuTonic(key, directive.policy);
  const delta = pitch.octave * 7 + pitch.step - (directive.referenceOctave * 7 + tonic.step);
  const degree0 = ((delta % 7) + 7) % 7;
  const octaveShift = Math.floor(delta / 7);
  const expected =
    midiOf({ step: tonic.step, alter: tonic.alter, octave: directive.referenceOctave }) +
    octaveShift * 12 +
    MAJOR_SEMITONES[degree0];
  return {
    degree: (degree0 + 1) as JianpuGlyph["degree"],
    alter: midiOf(pitch) - expected,
    octaveShift,
  };
}
