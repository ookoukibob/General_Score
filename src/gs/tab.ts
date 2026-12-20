import type { Fingering, FrettedString, NoteEvent, Notehead, StringInstrument } from "./model.ts";
import { midiOf, type SpelledPitch } from "./pitch.ts";

/**
 * Version-1 temperament law, and the only place it lives:
 * fret 0 is the open string, and each fret is one equal-tempered semitone.
 */
export function soundingMidi(open: SpelledPitch, fret: number): number {
  return midiOf(open) + fret;
}

export function stringsInDisplayOrder(instrument: StringInstrument): FrettedString[] {
  return [...instrument.strings].sort((a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id));
}

/** Top tab line is string 1. Shared by MusicXML and alphaTex; it is not the core identity of a string. */
export function tabStringNumber(instrument: StringInstrument, stringId: string): number {
  const index = stringsInDisplayOrder(instrument).findIndex((string) => string.id === stringId);
  if (index < 0) throw new Error(`未知的弦 ${stringId}`);
  return index + 1;
}

export function stringById(instrument: StringInstrument, stringId: string): FrettedString | undefined {
  return instrument.strings.find((string) => string.id === stringId);
}

/**
 * Costs are named so a fingering can be audited. They are a phase-0 policy,
 * not a claim about the one true guitar technique.
 */
export const TAB_COST = {
  perFret: 1,
  aboveTwelfth: 2,
  stringChange: 5,
  perFretFromAnchor: 2,
  beyondSpan: 8,
  comfortSpan: 4,
} as const;

export type HandAnchor = { stringId: string; fret: number } | null;

export type FingeringCandidate = {
  stringId: string;
  fret: number;
  cost: number;
  blocked: boolean;
  factors: { name: string; value: number }[];
};

export function fingeringSounds(instrument: StringInstrument, pitch: SpelledPitch, fingering: Fingering): boolean {
  const string = stringById(instrument, fingering.stringId);
  if (!string) return false;
  if (fingering.fret < 0 || fingering.fret > string.fretCount) return false;
  return soundingMidi(string.open, fingering.fret) === midiOf(pitch);
}

export function candidatesFor(
  instrument: StringInstrument,
  pitch: SpelledPitch,
  anchor: HandAnchor,
  blockedStringIds: ReadonlySet<string> = new Set(),
): FingeringCandidate[] {
  const target = midiOf(pitch);
  const found: FingeringCandidate[] = [];
  for (const string of stringsInDisplayOrder(instrument)) {
    const fret = target - midiOf(string.open);
    if (!Number.isInteger(fret) || fret < 0 || fret > string.fretCount) continue;
    const factors: { name: string; value: number }[] = [];
    let cost = TAB_COST.perFret * fret;
    factors.push({ name: "品位", value: TAB_COST.perFret * fret });
    if (fret > 12) {
      const extra = TAB_COST.aboveTwelfth * (fret - 12);
      cost += extra;
      factors.push({ name: "高于 12 品", value: extra });
    }
    if (anchor && anchor.stringId !== string.id) {
      cost += TAB_COST.stringChange;
      factors.push({ name: "换弦", value: TAB_COST.stringChange });
    }
    if (anchor) {
      const distance = Math.abs(fret - anchor.fret);
      const travel = TAB_COST.perFretFromAnchor * distance;
      cost += travel;
      factors.push({ name: "离上一把位", value: travel });
      if (distance > TAB_COST.comfortSpan) {
        const stretch = TAB_COST.beyondSpan * (distance - TAB_COST.comfortSpan);
        cost += stretch;
        factors.push({ name: "超出舒适把位", value: stretch });
      }
    }
    found.push({
      stringId: string.id,
      fret,
      cost,
      blocked: blockedStringIds.has(string.id),
      factors,
    });
  }
  found.sort((a, b) => a.cost - b.cost || a.fret - b.fret || a.stringId.localeCompare(b.stringId));
  return found;
}

function chooseAssignment(
  notes: Notehead[],
  instrument: StringInstrument,
  anchor: HandAnchor,
): Map<string, Fingering | undefined> {
  const assignment = new Map<string, Fingering | undefined>();
  const occupied = new Set<string>();
  for (const note of notes) {
    const fingering = note.fingering;
    if (fingering?.lock === "position") {
      // Manual positions are authored intent, not solver hints. Keep them even
      // when invalid so validation can expose the conflict instead of silently
      // moving the note. Explicit instrument-edit operations may invalidate a
      // lock before invoking the solver.
      assignment.set(note.id, fingering);
      occupied.add(fingering.stringId);
    }
  }
  const free = notes.filter((note) => !assignment.has(note.id));
  const best: { current: { cost: number; key: string; chosen: Map<string, Fingering> } | null } = { current: null };

  function search(index: number, cost: number, chosen: Map<string, Fingering>) {
    if (best.current && cost >= best.current.cost) return;
    if (index >= free.length) {
      const key = [...chosen.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([id, fingering]) => `${id}:${fingering.stringId}:${fingering.fret}`)
        .join("|");
      if (!best.current || cost < best.current.cost || (cost === best.current.cost && key < best.current.key)) {
        best.current = { cost, key, chosen: new Map(chosen) };
      }
      return;
    }
    const note = free[index];
    const options = candidatesFor(instrument, note.pitch, anchor, occupied).filter((item) => !item.blocked);
    if (options.length === 0) {
      search(index + 1, cost, chosen);
      return;
    }
    for (const option of options) {
      occupied.add(option.stringId);
      chosen.set(note.id, { stringId: option.stringId, fret: option.fret, lock: "auto" });
      search(index + 1, cost + option.cost, chosen);
      chosen.delete(note.id);
      occupied.delete(option.stringId);
    }
  }

  search(0, 0, new Map());
  for (const note of free) {
    assignment.set(note.id, best.current?.chosen.get(note.id));
  }
  return assignment;
}

export function resolveEvent(instrument: StringInstrument, event: NoteEvent, anchor: HandAnchor): NoteEvent {
  const assignment = chooseAssignment(event.notes, instrument, anchor);
  return {
    ...event,
    notes: event.notes.map((note) => {
      const fingering = assignment.get(note.id);
      if (fingering) return { ...note, fingering };
      if (note.fingering?.lock === "position") return note;
      return { ...note, fingering: undefined };
    }),
  };
}

export function anchorFromEvent(event: NoteEvent): HandAnchor {
  const fingerings = event.notes.flatMap((note) => (note.fingering ? [note.fingering] : []));
  if (fingerings.length === 0) return null;
  const lowest = [...fingerings].sort((a, b) => a.fret - b.fret || a.stringId.localeCompare(b.stringId))[0];
  return { stringId: lowest.stringId, fret: lowest.fret };
}
