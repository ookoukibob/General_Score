import type { Part } from "./model.ts";

/**
 * A v1 cursor is an event position within one voice stream. Chord noteheads
 * share one rhythmic position; navigation therefore moves by event, not head.
 * Measures are visited in order and voices are selected by their array index.
 */
export type VoiceCursorPosition =
  | {
      kind: "note";
      eventId: string;
      noteId: string;
      measureIndex: number;
      eventIndex: number;
    }
  | {
      kind: "rest";
      eventId: string;
      measureIndex: number;
      eventIndex: number;
    };

/** Return the sequential edit positions for one voice across the whole part. */
export function listVoiceCursorPositions(
  part: Part,
  voiceIndex: number,
): VoiceCursorPosition[] {
  const positions: VoiceCursorPosition[] = [];
  for (let measureIndex = 0; measureIndex < part.measures.length; measureIndex += 1) {
    const voice = part.measures[measureIndex].voices[voiceIndex];
    if (!voice) continue;
    for (let eventIndex = 0; eventIndex < voice.events.length; eventIndex += 1) {
      const event = voice.events[eventIndex];
      if (event.kind === "notes") {
        const firstNote = event.notes[0];
        if (!firstNote) continue;
        positions.push({
          kind: "note",
          eventId: event.id,
          noteId: firstNote.id,
          measureIndex,
          eventIndex,
        });
      } else {
        positions.push({
          kind: "rest",
          eventId: event.id,
          measureIndex,
          eventIndex,
        });
      }
    }
  }
  return positions;
}

/** Find the chronological cursor index for a selected event, or -1. */
export function findVoiceCursorIndex(
  positions: readonly VoiceCursorPosition[],
  eventId: string,
): number {
  return positions.findIndex((position) => position.eventId === eventId);
}
