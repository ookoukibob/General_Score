import assert from "node:assert/strict";
import { test } from "node:test";
import { rat, ratAdd, ratCmp, ratEq } from "./rational.ts";
import { parsePitch } from "./pitch.ts";
import { keyAlterForStep, keySignatureAccidentals, printedAccidental, staffSteps } from "./staff.ts";
import { jianpuGlyph, jianpuLabel } from "./jianpu.ts";

test("rational values normalize signs and equivalent fractions compare equal", () => {
  assert.deepEqual(rat(2, 4), { num: 1, den: 2 });
  assert.deepEqual(rat(1, -2), { num: -1, den: 2 });
  assert.equal(ratEq(rat(2, 4), rat(3, 6)), true);
  assert.equal(ratCmp(rat(1, 3), rat(1, 2)), -1);
});

test("rational comparison uses exact integer arithmetic for large cross-products", () => {
  const left = rat(9_000_000_000, 9_000_000_001);
  const right = rat(8_999_999_999, 9_000_000_000);
  assert.equal(ratCmp(left, right), 1);
});

test("rational arithmetic rejects unsafe inputs and unsafe results", () => {
  assert.throws(() => rat(Number.MAX_SAFE_INTEGER + 1, 1));
  assert.throws(() => ratAdd(rat(Number.MAX_SAFE_INTEGER), rat(1)));
});

test("staff positions use the selected G, F, or C clef line", () => {
  assert.equal(staffSteps(parsePitch("E4"), { sign: "G", line: 2 }), 0);
  assert.equal(staffSteps(parsePitch("G2"), { sign: "F", line: 4 }), 0);
  assert.equal(staffSteps(parsePitch("F3"), { sign: "C", line: 3 }), 0);
  assert.equal(staffSteps(parsePitch("C4"), { sign: "C", line: 3 }), 4);
  assert.equal(staffSteps(parsePitch("D3"), { sign: "C", line: 4 }), 0);
});

test("key signatures and staff accidentals follow the circle of fifths", () => {
  assert.equal(keyAlterForStep(2, 3), 1);
  assert.equal(keyAlterForStep(2, 0), 1);
  assert.equal(keyAlterForStep(-3, 6), -1);
  assert.deepEqual(keySignatureAccidentals({ fifths: 2, mode: "major" }).map((item) => item.step), [3, 0]);
  assert.equal(printedAccidental(parsePitch("F4"), 1), "natural");
  assert.equal(printedAccidental(parsePitch("F#4"), 1), null);
});

test("jianpu projection preserves scale degree, chromatic alteration, and octave dots", () => {
  const cMajor = { fifths: 0, mode: "major" as const };
  const movable = { policy: { kind: "movable-do-major" as const }, referenceOctave: 4 };
  assert.equal(jianpuLabel(cMajor, movable), "1=C");
  assert.deepEqual(jianpuGlyph(parsePitch("C4"), cMajor, movable), { degree: 1, alter: 0, octaveShift: 0 });
  assert.deepEqual(jianpuGlyph(parsePitch("D4"), cMajor, movable), { degree: 2, alter: 0, octaveShift: 0 });
  assert.deepEqual(jianpuGlyph(parsePitch("C5"), cMajor, movable), { degree: 1, alter: 0, octaveShift: 1 });
  assert.deepEqual(jianpuGlyph(parsePitch("B3"), cMajor, movable), { degree: 7, alter: 0, octaveShift: -1 });
  assert.deepEqual(jianpuGlyph(parsePitch("C#4"), cMajor, movable), { degree: 1, alter: 1, octaveShift: 0 });
});

test("minor tonic policy derives the relative minor from the key signature", () => {
  const aMinor = { fifths: 0, mode: "minor" as const };
  const movableTonic = { policy: { kind: "movable-do-tonic" as const }, referenceOctave: 4 };
  assert.equal(jianpuLabel(aMinor, movableTonic), "1=A");
  assert.deepEqual(jianpuGlyph(parsePitch("A4"), aMinor, movableTonic), { degree: 1, alter: 0, octaveShift: 0 });
  assert.deepEqual(jianpuGlyph(parsePitch("C4"), aMinor, movableTonic), { degree: 3, alter: -1, octaveShift: -1 });
});
