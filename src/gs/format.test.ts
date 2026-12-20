import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGsJson, serializeGsJson } from "./format.ts";
import { commitScore, createScoreHistory, undoScore, redoScore, canRedoScore, canUndoScore, executeScoreOperation } from "./history.ts";
import { addString, moveFingering } from "./operations.ts";
import type { Score } from "./model.ts";
import { parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";

function fixture(): Score {
  return { title: "Codec test", composer: "", parts: [{
    id: "p1", name: "Guitar",
    instrument: { id: "i1", name: "Custom", temperament: { kind: "12tet" }, strings: [{ id: "s1", displayOrder: 0, open: parsePitch("E4"), fretCount: 22 }] },
    jianpu: { policy: { kind: "movable-do-major" }, referenceOctave: 4 },
    clef: { sign: "G", line: 2 },
    measures: [{ id: "m1", key: { fifths: 0, mode: "major" }, time: { beats: 4, beatUnit: 4 }, voices: [{
      id: "v1", events: [{ kind: "notes", id: "e1", duration: rat(1), notes: [{ id: "n1", pitch: parsePitch("E4"), fingering: { stringId: "s1", fret: 0, lock: "position" } }] }]
    }] }],
  }] };
}

test("General Score JSON round-trips canonical music data", () => {
  const score = fixture();
  const json = serializeGsJson(score);
  const parsed = parseGsJson(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.score, score);
  assert.equal(parsed.format, "general-score");
  assert.equal(parsed.version, 1);
});

test("General Score JSON rejects malformed data, unknown versions, and semantic violations", () => {
  const malformed = parseGsJson("{not json");
  const wrongFormat = parseGsJson(JSON.stringify({ format: "other", version: 1, score: {} }));
  const futureVersion = parseGsJson(JSON.stringify({ format: "general-score", version: 99, score: {} }));
  assert.equal(malformed.ok, false);
  assert.equal(wrongFormat.ok, false);
  assert.equal(futureVersion.ok, false);
  if (!malformed.ok) assert.equal(malformed.code, "invalid-json");
  if (!wrongFormat.ok) assert.equal(wrongFormat.code, "unsupported-format");
  if (!futureVersion.ok) assert.equal(futureVersion.code, "unsupported-version");
  const bad = JSON.parse(serializeGsJson(fixture())) as { score: Score };
  bad.score.parts[0].measures[0].voices[0].events[0].duration = { num: 2, den: 2 };
  const invalidScore = parseGsJson(JSON.stringify({ format: "general-score", version: 1, score: bad.score }));
  assert.equal(invalidScore.ok, false);
  if (!invalidScore.ok) assert.equal(invalidScore.code, "invalid-envelope");
});

test("score history supports bounded undo, redo, and future invalidation", () => {
  const initial = fixture();
  const second = { ...initial, title: "Second" };
  const third = { ...initial, title: "Third" };
  let history = createScoreHistory(initial, 2);
  history = commitScore(history, second);
  history = commitScore(history, third);
  assert.equal(canUndoScore(history), true);
  assert.equal(history.past.length, 2);
  history = undoScore(history);
  assert.equal(history.present, second);
  assert.equal(canRedoScore(history), true);
  history = redoScore(history);
  assert.equal(history.present, third);
  history = undoScore(history);
  const edited = { ...history.present, title: "Branch" };
  history = commitScore(history, edited);
  assert.equal(canRedoScore(history), false);
});

test("score operations enter history only after accepted canonical changes", () => {
  const initial = fixture();
  const history = createScoreHistory(initial);
  const rejected = executeScoreOperation(history, (score) => moveFingering(score, "n1", "s1", 1));
  assert.equal(rejected.ok, false);
  assert.equal(rejected.history, history);
  assert.equal(rejected.history.past.length, 0);
  const accepted = executeScoreOperation(history, (score) => addString(score, "p1", { step: 0, alter: 0, octave: 3 }, 18));
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.history.present.parts[0].instrument.strings.length, 2);
  assert.equal(accepted.history.past.length, 1);
  assert.equal(canUndoScore(accepted.history), true);
});
