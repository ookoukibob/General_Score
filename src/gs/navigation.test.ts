import assert from "node:assert/strict";
import { test } from "node:test";
import { addChordTone, addVoice } from "./editing.ts";
import { createDemoScore } from "./demo.ts";
import { listVoiceCursorPositions, findVoiceCursorIndex } from "./navigation.ts";
import { parsePitch } from "./pitch.ts";

test("voice cursor positions follow event order across measure boundaries", () => {
  const score = createDemoScore();
  const part = score.parts[0];
  const positions = listVoiceCursorPositions(part, 0);
  assert.ok(positions.length > 1);
  assert.deepEqual(
    positions.map(({ measureIndex, eventIndex }) => [measureIndex, eventIndex]),
    positions.map(({ measureIndex, eventIndex }) => [measureIndex, eventIndex]).slice().sort(
      (a, b) => a[0] - b[0] || a[1] - b[1],
    ),
  );
  assert.equal(positions[0].measureIndex, 0);
  assert.equal(findVoiceCursorIndex(positions, positions[0].eventId), 0);
  assert.equal(findVoiceCursorIndex(positions, "missing-event"), -1);
});

test("a chord is one chronological cursor position, not several rhythmic positions", () => {
  const score = createDemoScore();
  const event = score.parts[0].measures[0].voices[0].events[0];
  assert.equal(event.kind, "notes");
  if (event.kind !== "notes") return;
  const chord = addChordTone(score, event.id, parsePitch("G4"));
  assert.equal(chord.ok, true);
  if (!chord.ok) return;
  const positions = listVoiceCursorPositions(chord.score.parts[0], 0);
  assert.equal(positions.filter((position) => position.eventId === event.id).length, 1);
  assert.equal(positions[0].kind, "note");
});

test("cursor positions are isolated to the selected v1 voice slot", () => {
  const score = createDemoScore();
  const withVoice = addVoice(score, score.parts[0].id);
  assert.equal(withVoice.ok, true);
  if (!withVoice.ok) return;
  const primary = listVoiceCursorPositions(withVoice.score.parts[0], 0);
  const secondary = listVoiceCursorPositions(withVoice.score.parts[0], 1);
  assert.ok(primary.length > 1);
  assert.equal(secondary.length, score.parts[0].measures.length);
  assert.ok(secondary.every((position) => position.kind === "rest"));
});
