import type { Rational } from "./rational.ts";
import type { SpelledPitch } from "./pitch.ts";

/**
 * Canonical score. Notation views are projections of this tree.
 * Version 0 documents store it directly; the shape is not a compatibility promise.
 */
export type Score = {
  title: string;
  composer: string;
  parts: Part[];
};

export type Part = {
  id: string;
  name: string;
  instrument: StringInstrument;
  /** Notation directive. Does not change sounding pitch. */
  jianpu: JianpuDirective;
  /** Notation directive. Does not change sounding pitch. */
  clef: Clef;
  measures: Measure[];
};

/**
 * Generic fretted instrument. String count, order, open pitch and fret count
 * are data. Nothing in the engine special-cases guitar or bass.
 * temperament is recorded so a later non-12-TET model is a versioned change,
 * not a silent reinterpretation of `fret`.
 */
export type StringInstrument = {
  id: string;
  name: string;
  temperament: { kind: "12tet" };
  strings: FrettedString[];
};

export type FrettedString = {
  id: string;
  /** 0 is the top line of tab. Independent of pitch, so re-entrant tunings are legal. */
  displayOrder: number;
  open: SpelledPitch;
  /** Highest playable fret. Fret 0 is the open string. Legal frets are 0..fretCount. */
  fretCount: number;
};

export type JianpuPolicy =
  | { kind: "movable-do-major" }
  | { kind: "movable-do-tonic" }
  | { kind: "fixed-do"; tonic: SpelledPitch };

export type JianpuDirective = {
  policy: JianpuPolicy;
  /**
   * Scientific octave in which degree 1 has no octave dot.
   * A writing choice, stored explicitly because it is not recoverable from pitch.
   */
  referenceOctave: number;
};

export type Clef = {
  sign: "G" | "F" | "C";
  line: number;
};

export type KeySignature = {
  /** MusicXML fifths. Positive is sharps. */
  fifths: number;
  mode: "major" | "minor";
};

export type TimeSignature = {
  beats: number;
  beatUnit: number;
};

/** Attributes are materialized on every measure so no bar depends on a hidden carry. */
export type Measure = {
  id: string;
  key: KeySignature;
  time: TimeSignature;
  voices: Voice[];
};

export type Voice = {
  id: string;
  events: Event[];
};

export type Event = NoteEvent | RestEvent;

export type RestEvent = {
  kind: "rest";
  id: string;
  duration: Rational;
};

export type NoteEvent = {
  kind: "notes";
  id: string;
  duration: Rational;
  notes: Notehead[];
};

export type Notehead = {
  id: string;
  pitch: SpelledPitch;
  fingering?: Fingering;
};

/**
 * `auto` may be replaced by the solver.
 * `position` is an authored string/fret. Pitch-changing operations may not
 * move it to another string; if the locked string cannot sound the new pitch,
 * the edit is rejected and the score is left untouched.
 */
export type Fingering = {
  stringId: string;
  fret: number;
  lock: "auto" | "position";
};
