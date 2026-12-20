export const STEP_NAMES = ["C", "D", "E", "F", "G", "A", "B"] as const;
export type Step = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Semitone of the natural step within an octave. */
export const STEP_PC = [0, 2, 4, 5, 7, 9, 11] as const;

/**
 * Spelled pitch. Sounding pitch is derived; C#4 and Db4 are different spellings
 * of the same sounding pitch and must survive staff and jianpu projection.
 */
export type SpelledPitch = {
  readonly step: Step;
  readonly alter: number;
  readonly octave: number;
};

export type AccidentalPreference = "sharp" | "flat";

/** MIDI note number. C4 (middle C) is 60. */
export function midiOf(pitch: SpelledPitch): number {
  return (pitch.octave + 1) * 12 + STEP_PC[pitch.step] + pitch.alter;
}

export function soundingEqual(a: SpelledPitch, b: SpelledPitch): boolean {
  return midiOf(a) === midiOf(b);
}

export function spellEqual(a: SpelledPitch, b: SpelledPitch): boolean {
  return a.step === b.step && a.alter === b.alter && a.octave === b.octave;
}

export function spellMidi(midi: number, preference: AccidentalPreference): SpelledPitch {
  const octave = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  const sharp: ReadonlyArray<readonly [Step, number]> = [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [2, 0],
    [3, 0],
    [3, 1],
    [4, 0],
    [4, 1],
    [5, 0],
    [5, 1],
    [6, 0],
  ];
  const flat: ReadonlyArray<readonly [Step, number]> = [
    [0, 0],
    [1, -1],
    [1, 0],
    [2, -1],
    [2, 0],
    [3, 0],
    [4, -1],
    [4, 0],
    [5, -1],
    [5, 0],
    [6, -1],
    [6, 0],
  ];
  const [step, alter] = (preference === "flat" ? flat : sharp)[pc];
  return { step, alter, octave };
}

/**
 * Nearest common spelling of `midi`, starting from `from`.
 * Prefers |alter| <= 1, then the smallest alteration, then keeping the letter.
 * A chromatic step up from E therefore becomes F, not E#.
 */
export function spellNear(from: SpelledPitch, midi: number): SpelledPitch {
  const preference: AccidentalPreference = from.alter < 0 ? "flat" : "sharp";
  const options: SpelledPitch[] = [];
  for (let step = 0; step <= 6; step += 1) {
    for (let octave = from.octave - 1; octave <= from.octave + 1; octave += 1) {
      const alter = midi - ((octave + 1) * 12 + STEP_PC[step as Step]);
      if (alter >= -1 && alter <= 1) options.push({ step: step as Step, alter, octave });
    }
  }
  options.sort((a, b) => {
    const byAlter = Math.abs(a.alter) - Math.abs(b.alter);
    if (byAlter) return byAlter;
    const sameA = a.step === from.step ? 0 : 1;
    const sameB = b.step === from.step ? 0 : 1;
    if (sameA !== sameB) return sameA - sameB;
    const pref = (pitch: SpelledPitch) =>
      preference === "flat" ? (pitch.alter <= 0 ? 0 : 1) : pitch.alter >= 0 ? 0 : 1;
    return pref(a) - pref(b);
  });
  return options[0] ?? spellMidi(midi, preference);
}

export function enharmonicAlternatives(pitch: SpelledPitch): SpelledPitch[] {
  const midi = midiOf(pitch);
  const found: SpelledPitch[] = [];
  for (let step = 0; step <= 6; step += 1) {
    for (let octave = pitch.octave - 1; octave <= pitch.octave + 1; octave += 1) {
      const alter = midi - ((octave + 1) * 12 + STEP_PC[step as Step]);
      if (alter < -1 || alter > 1) continue;
      const candidate = { step: step as Step, alter, octave };
      if (spellEqual(candidate, pitch)) continue;
      if (found.some((item) => spellEqual(item, candidate))) continue;
      found.push(candidate);
    }
  }
  return found;
}

export function formatPitch(pitch: SpelledPitch): string {
  const accidental =
    pitch.alter === 0
      ? ""
      : pitch.alter === 1
        ? "#"
        : pitch.alter === -1
          ? "b"
          : pitch.alter === 2
            ? "##"
            : pitch.alter === -2
              ? "bb"
              : `(${pitch.alter > 0 ? "+" : ""}${pitch.alter})`;
  return `${STEP_NAMES[pitch.step]}${accidental}${pitch.octave}`;
}

export function formatPitchClass(pitch: Pick<SpelledPitch, "step" | "alter">): string {
  return formatPitch({ step: pitch.step, alter: pitch.alter, octave: 0 }).replace(/0$/, "");
}

export function parsePitch(text: string): SpelledPitch {
  const match = /^([A-Ga-g])(#{1,2}|b{1,2}|x)?(-?\d+)$/.exec(text.trim());
  if (!match) throw new Error(`无法识别音高 “${text}”`);
  const step = STEP_NAMES.indexOf(match[1].toUpperCase() as (typeof STEP_NAMES)[number]);
  if (step < 0) throw new Error(`无法识别音高 “${text}”`);
  const accidental = match[2] ?? "";
  const alter = accidental === "x" ? 2 : accidental === "#" ? 1 : accidental === "##" ? 2 : accidental === "b" ? -1 : accidental === "bb" ? -2 : 0;
  return { step: step as Step, alter, octave: Number(match[3]) };
}

/** Major-key tonic spelling for MusicXML `fifths` in -7..7. Not derived from a flat/sharp default, because Cb is not B. */
const MAJOR_TONICS: ReadonlyArray<{ step: Step; alter: number }> = [
  { step: 0, alter: -1 },
  { step: 4, alter: -1 },
  { step: 1, alter: -1 },
  { step: 5, alter: -1 },
  { step: 2, alter: -1 },
  { step: 6, alter: -1 },
  { step: 3, alter: 0 },
  { step: 0, alter: 0 },
  { step: 4, alter: 0 },
  { step: 1, alter: 0 },
  { step: 5, alter: 0 },
  { step: 2, alter: 0 },
  { step: 6, alter: 0 },
  { step: 3, alter: 1 },
  { step: 0, alter: 1 },
];

export function majorTonic(fifths: number): { step: Step; alter: number } {
  if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) {
    throw new Error(`fifths 超出 -7..7：${fifths}`);
  }
  return MAJOR_TONICS[fifths + 7];
}

export function minorTonic(fifths: number): { step: Step; alter: number } {
  const major = majorTonic(fifths);
  const midi = (4 + 1) * 12 + STEP_PC[major.step] + major.alter - 3;
  const spelled = spellMidi(midi, fifths < 0 ? "flat" : "sharp");
  return { step: spelled.step, alter: spelled.alter };
}
