import assert from "node:assert/strict";
import { test } from "node:test";
import type { Score } from "./model.ts";
import { moveFingering, setJianpu, setPitch } from "./operations.ts";
import { projectMeasure } from "./projections.ts";
import { parsePitch, midiOf } from "./pitch.ts";
import { rat } from "./rational.ts";

function fixture(): Score {
  return {
    title: "Projection fixture", composer: "",
    parts: [{
      id: "p1", name: "Guitar",
      instrument: { id: "i1", name: "Two strings", temperament: { kind: "12tet" }, strings: [
        { id: "high", displayOrder: 0, open: parsePitch("E4"), fretCount: 22 },
        { id: "low", displayOrder: 1, open: parsePitch("B3"), fretCount: 22 },
      ] },
      jianpu: { policy: { kind: "movable-do-major" }, referenceOctave: 4 },
      clef: { sign: "G", line: 2 },
      measures: [{
        id: "m1", key: { fifths: 0, mode: "major" }, time: { beats: 4, beatUnit: 4 },
        voices: [{ id: "v1", events: [{
          kind: "notes", id: "e1", duration: rat(1),
          notes: [{ id: "n1", pitch: parsePitch("E4"), fingering: { stringId: "high", fret: 0, lock: "position" } }],
        }] }],
      }],
    }],
  };
}

test("position-only edits change TAB projection but preserve staff and jianpu semantics", () => {
  const before = fixture();
  const changed = moveFingering(before, "n1", "low", 5);
  assert.equal(changed.ok, true);
  if (!changed.ok) return;
  const beforeView = projectMeasure(before.parts[0], 0);
  const afterView = projectMeasure(changed.score.parts[0], 0);
  assert.equal(afterView.events[0].notes[0].soundingMidi, beforeView.events[0].notes[0].soundingMidi);
  assert.deepEqual(afterView.events[0].notes[0].jianpu, beforeView.events[0].notes[0].jianpu);
  assert.deepEqual(afterView.events[0].notes[0].staff, beforeView.events[0].notes[0].staff);
  assert.notDeepEqual(afterView.events[0].notes[0].tab, beforeView.events[0].notes[0].tab);
  assert.deepEqual(afterView.events[0].notes[0].tab, { stringId: "low", stringNumber: 2, fret: 5 });
});

test("pitch edits update all three derived projections from the canonical note", () => {
  const changed = setPitch(fixture(), "n1", parsePitch("F4"));
  assert.equal(changed.ok, true);
  if (!changed.ok) return;
  const projection = projectMeasure(changed.score.parts[0], 0).events[0].notes[0];
  assert.equal(projection.soundingMidi, midiOf(parsePitch("F4")));
  assert.equal(projection.jianpu.degree, 4);
  assert.equal(projection.staff.step, 1);
  assert.deepEqual(projection.tab, { stringId: "high", stringNumber: 1, fret: 1 });
});

test("notation-only jianpu policy changes only the jianpu projection", () => {
  const changed = setJianpu(fixture(), "p1", { policy: { kind: "fixed-do", tonic: parsePitch("D4") }, referenceOctave: 4 });
  assert.equal(changed.ok, true);
  if (!changed.ok) return;
  const projection = projectMeasure(changed.score.parts[0], 0).events[0].notes[0];
  assert.equal(projection.soundingMidi, midiOf(parsePitch("E4")));
  assert.equal(projection.jianpu.degree, 2);
  assert.equal(projection.staff.step, 0);
  assert.deepEqual(projection.tab, { stringId: "high", stringNumber: 1, fret: 0 });
});
