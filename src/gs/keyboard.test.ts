import assert from "node:assert/strict";
import { test } from "node:test";
import { entryDurationForKey, entryDurationName, pitchForLetter } from "./keyboard.ts";
import { rat } from "./rational.ts";

test("numeric note-entry keys map to exact binary durations", () => {
  const expected = {
    "1": rat(1, 64),
    "2": rat(1, 32),
    "3": rat(1, 16),
    "4": rat(1, 8),
    "5": rat(1, 4),
    "6": rat(1, 2),
    "7": rat(1, 1),
  };
  for (const [key, duration] of Object.entries(expected)) {
    assert.deepEqual(entryDurationForKey(key), duration);
  }
  assert.equal(entryDurationForKey("0"), null);
  assert.equal(entryDurationForKey("8"), null);
  assert.equal(entryDurationName("1/4"), "Quarter");
  assert.equal(entryDurationName("3/16"), "3/16");
});

test("pitch keys preserve letter spelling and explicit accidentals", () => {
  assert.deepEqual(pitchForLetter("c", 4), { step: 0, alter: 0, octave: 4 });
  assert.deepEqual(pitchForLetter("G", 3, 1), { step: 4, alter: 1, octave: 3 });
  assert.deepEqual(pitchForLetter("B", 5, -1), { step: 6, alter: -1, octave: 5 });
  assert.deepEqual(pitchForLetter("B", 4, undefined, -1), { step: 6, alter: -1, octave: 4 });
  assert.deepEqual(pitchForLetter("F", 4, undefined, 1), { step: 3, alter: 1, octave: 4 });
  assert.deepEqual(pitchForLetter("B", 4, 0, -1), { step: 6, alter: 0, octave: 4 });
  assert.equal(pitchForLetter("H", 4), null);
  assert.equal(pitchForLetter("A", 11), null);
});
