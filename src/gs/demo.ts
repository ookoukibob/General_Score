import { guitarStandard } from "./instrument.ts";
import type { Measure, Score } from "./model.ts";
import { parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";
import { resolveAutoFingerings } from "./operations.ts";

const melodies = [
  ["C4", "D4", "E4", "G4"],
  ["A4", "G4", "E4", "D4"],
  ["C4", "E4", "G4", "C5"],
  ["B4", "A4", "G4", "C4"],
] as const;

function measures(): Measure[] {
  return melodies.map((notes, measureIndex) => ({
    id: "measure-" + (measureIndex + 1),
    key: { fifths: 0, mode: "major" },
    time: { beats: 4, beatUnit: 4 },
    voices: [
      {
        id: "voice-" + (measureIndex + 1),
        events: notes.map((value, noteIndex) => ({
          kind: "notes" as const,
          id: "event-" + (measureIndex + 1) + "-" + (noteIndex + 1),
          duration: rat(1, 4),
          notes: [
            {
              id: "note-" + (measureIndex + 1) + "-" + (noteIndex + 1),
              pitch: parsePitch(value),
            },
          ],
        })),
      },
    ],
  }));
}

export function createDemoScore(): Score {
  return resolveAutoFingerings({
    title: "A Small Beginning",
    composer: "General Score",
    parts: [
      {
        id: "part-guitar",
        name: "Guitar",
        instrument: guitarStandard(),
        jianpu: {
          policy: { kind: "movable-do-major" },
          referenceOctave: 4,
        },
        clef: { sign: "G", line: 2 },
        measures: measures(),
      },
    ],
  });
}
