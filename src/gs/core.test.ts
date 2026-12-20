import assert from "node:assert/strict";
import { test } from "node:test";
import { addString, applySoundingPosition, moveFingering, moveString, removeString, respell, setPitch, updateString } from "./operations.ts";
import { resolveEvent } from "./tab.ts";
import type { Score } from "./model.ts";
import { midiOf, parsePitch, spellEqual } from "./pitch.ts";
import { rat } from "./rational.ts";
import { validateScore } from "./validate.ts";

function fixture(): Score {
  return {
    title: "TAB invariants",
    composer: "",
    parts: [
      {
        id: "part-1",
        name: "Instrument",
        instrument: {
          id: "instrument-1",
          name: "Two strings",
          temperament: { kind: "12tet" },
          strings: [
            { id: "high", displayOrder: 0, open: parsePitch("E4"), fretCount: 22 },
            { id: "low", displayOrder: 1, open: parsePitch("B3"), fretCount: 22 },
          ],
        },
        jianpu: { policy: { kind: "movable-do-major" }, referenceOctave: 4 },
        clef: { sign: "G", line: 2 },
        measures: [
          {
            id: "measure-1",
            key: { fifths: 0, mode: "major" },
            time: { beats: 4, beatUnit: 4 },
            voices: [
              {
                id: "voice-1",
                events: [
                  {
                    kind: "notes",
                    id: "event-1",
                    duration: rat(1),
                    notes: [
                      {
                        id: "note-1",
                        pitch: parsePitch("E4"),
                        fingering: { stringId: "high", fret: 0, lock: "position" },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

function firstNote(score: Score) {
  const event = score.parts[0].measures[0].voices[0].events[0];
  if (event.kind !== "notes") throw new Error("fixture event must be notes");
  return event.notes[0];
}

test("adding a string preserves existing manual fingering locks", () => {
  const result = addString(fixture(), "part-1", parsePitch("C3"), 24);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(firstNote(result.score).fingering, {
    stringId: "high",
    fret: 0,
    lock: "position",
  });
  assert.deepEqual(validateScore(result.score), []);
});

test("removing a string reassigns affected notes without retaining a dangling string id", () => {
  const result = removeString(fixture(), "part-1", "high");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(firstNote(result.score).fingering, {
    stringId: "low",
    fret: 5,
    lock: "auto",
  });
  assert.deepEqual(validateScore(result.score), []);
});

test("adding or updating a string rejects non-integer or negative fret counts", () => {
  const base = fixture();
  const addedNegative = addString(base, "part-1", parsePitch("C3"), -1);
  const addedFraction = addString(base, "part-1", parsePitch("C3"), 12.5);
  const updated = updateString(base, "part-1", "high", { fretCount: -1 });
  for (const result of [addedNegative, addedFraction, updated]) {
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason.code, "invalid-fret-count");
  }
});

test("operations reject unknown strings instead of reporting a successful no-op", () => {
  const base = fixture();
  const moved = moveString(base, "part-1", "missing", 1);
  const removed = removeString(base, "part-1", "missing");
  assert.equal(moved.ok, false);
  assert.equal(removed.ok, false);
  if (!moved.ok) assert.equal(moved.reason.code, "unknown-string");
  if (!removed.ok) assert.equal(removed.reason.code, "unknown-string");
});

test("automatic resolution never silently moves an invalid manual fingering lock", () => {
  const base = fixture();
  const measure = base.parts[0].measures[0];
  const voice = measure.voices[0];
  const event = voice.events[0];
  if (event.kind !== "notes") throw new Error("fixture event must be notes");
  const invalid = { ...event, notes: [{ ...event.notes[0], pitch: parsePitch("F4") }] };
  const resolved = resolveEvent(base.parts[0].instrument, invalid, null);
  assert.deepEqual(resolved.notes[0].fingering, { stringId: "high", fret: 0, lock: "position" });
  const changed: Score = {
    ...base,
    parts: [{
      ...base.parts[0],
      measures: [{
        ...measure,
        voices: [{ ...voice, events: [resolved] }],
      }],
    }],
  };
  assert.ok(validateScore(changed).some((issue) => issue.code === "fingering-pitch-mismatch"));
});

test("moving TAB position preserves sounding pitch and manualizes the assignment", () => {
  const result = moveFingering(fixture(), "note-1", "low", 5);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(midiOf(firstNote(result.score).pitch), midiOf(parsePitch("E4")));
  assert.deepEqual(firstNote(result.score).fingering, { stringId: "low", fret: 5, lock: "position" });
});

test("a position-only TAB move rejects a fret that would change sounding pitch", () => {
  const base = fixture();
  const result = moveFingering(base, "note-1", "low", 6);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason.code, "would-change-pitch");
  assert.equal(firstNote(base).pitch.octave, 4);
});

test("changing pitch preserves a manual string lock and updates its fret", () => {
  const result = setPitch(fixture(), "note-1", parsePitch("F4"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(midiOf(firstNote(result.score).pitch), midiOf(parsePitch("F4")));
  assert.deepEqual(firstNote(result.score).fingering, { stringId: "high", fret: 1, lock: "position" });
});

test("changing pitch rejects a locked string that cannot reach the target", () => {
  const base = fixture();
  const result = setPitch(base, "note-1", parsePitch("D4"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason.code, "locked-string-cannot-sound");
  assert.deepEqual(firstNote(base).fingering, { stringId: "high", fret: 0, lock: "position" });
});

test("applying a sounding TAB position changes canonical pitch explicitly", () => {
  const result = applySoundingPosition(fixture(), "note-1", "high", 2);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(midiOf(firstNote(result.score).pitch), midiOf(parsePitch("F#4")));
  assert.deepEqual(firstNote(result.score).fingering, { stringId: "high", fret: 2, lock: "position" });
  assert.equal(result.audit.pitchChanged, true);
  assert.equal(result.audit.positionChanged, true);
});

test("enharmonic respelling changes written pitch but not sounding pitch or fingering", () => {
  const base = fixture();
  const result = respell(base, "note-1", parsePitch("Fb4"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(spellEqual(firstNote(result.score).pitch, parsePitch("Fb4")), true);
  assert.equal(midiOf(firstNote(result.score).pitch), midiOf(parsePitch("E4")));
  assert.deepEqual(firstNote(result.score).fingering, firstNote(base).fingering);
});

test("retuning a string invalidates only affected manual positions and re-solves them", () => {
  const result = updateString(fixture(), "part-1", "high", { open: parsePitch("D4") });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(firstNote(result.score).fingering, { stringId: "high", fret: 2, lock: "auto" });
  assert.deepEqual(validateScore(result.score), []);
});

test("reordering strings changes display order without changing stable fingering IDs", () => {
  const base = fixture();
  const result = moveString(base, "part-1", "high", 1);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(firstNote(result.score).fingering, firstNote(base).fingering);
  assert.equal(result.score.parts[0].instrument.strings.find((item) => item.id === "high")?.displayOrder, 1);
});
