import type { Event, Part } from "./model.ts";
import type { Rational } from "./rational.ts";
import { rat, ratAdd } from "./rational.ts";
import { jianpuGlyph, type JianpuGlyph } from "./jianpu.ts";
import { midiOf, type SpelledPitch } from "./pitch.ts";
import { printedAccidental, staffSteps, type PrintedAccidental } from "./staff.ts";
import { stringById, tabStringNumber } from "./tab.ts";

export type NotationNoteProjection = {
  noteId: string;
  pitch: SpelledPitch;
  soundingMidi: number;
  jianpu: JianpuGlyph;
  staff: { step: number; accidental: PrintedAccidental | null };
  tab: { stringId: string; stringNumber: number; fret: number } | null;
};

export type NotationEventProjection = {
  eventId: string;
  kind: Event["kind"];
  offset: Rational;
  duration: Rational;
  notes: NotationNoteProjection[];
};

export type MeasureProjection = {
  partId: string;
  measureId: string;
  voiceId: string;
  key: Part["measures"][number]["key"];
  time: Part["measures"][number]["time"];
  events: NotationEventProjection[];
};

/**
 * Project one canonical voice into the three notation domains. The output is
 * read-only derived data; edit operations must update the Score, then rerun
 * this projection rather than mutating notation-specific copies.
 */
export function projectMeasure(part: Part, measureIndex: number, voiceIndex = 0): MeasureProjection {
  const measure = part.measures[measureIndex];
  if (!measure) throw new Error(`Unknown measure index ${measureIndex} in part ${part.id}`);
  const voice = measure.voices[voiceIndex];
  if (!voice) throw new Error(`Unknown voice index ${voiceIndex} in measure ${measure.id}`);
  let offset = rat(0);
  const events: NotationEventProjection[] = voice.events.map((event) => {
    const projected: NotationEventProjection = {
      eventId: event.id,
      kind: event.kind,
      offset,
      duration: event.duration,
      notes: event.kind === "rest" ? [] : event.notes.map((note) => {
        const fingering = note.fingering;
        const string = fingering ? stringById(part.instrument, fingering.stringId) : undefined;
        return {
          noteId: note.id,
          pitch: note.pitch,
          soundingMidi: midiOf(note.pitch),
          jianpu: jianpuGlyph(note.pitch, measure.key, part.jianpu),
          staff: {
            step: staffSteps(note.pitch, part.clef),
            accidental: printedAccidental(note.pitch, measure.key.fifths),
          },
          tab: fingering && string
            ? {
                stringId: string.id,
                stringNumber: tabStringNumber(part.instrument, string.id),
                fret: fingering.fret,
              }
            : null,
        };
      }),
    };
    offset = ratAdd(offset, event.duration);
    return projected;
  });
  return {
    partId: part.id,
    measureId: measure.id,
    voiceId: voice.id,
    key: measure.key,
    time: measure.time,
    events,
  };
}
