import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addChordTone,
  addNoteToRest,
  addPart,
  addVoice,
  findEvent,
  removeNote,
  removePart,
  removeVoice,
  renamePart,
  setEventDuration,
  splitEvent,
} from "./editing.ts";
import { createDemoScore } from "./demo.ts";
import { bassStandard } from "./instrument.ts";
import { exportAlphaTex } from "./alphatex.ts";
import { parseGsJson, serializeGsJson } from "./format.ts";
import { parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";
import { validateScore } from "./validate.ts";
import type { Score } from "./model.ts";

function firstEvent(score = createDemoScore()) {
  return score.parts[0].measures[0].voices[0].events[0];
}

function firstNoteId(score = createDemoScore()) {
  const event = firstEvent(score);
  if (event.kind !== "notes") throw new Error("Expected note event");
  return event.notes[0].id;
}

test("splitting a note event preserves measure duration and produces unique identities", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = splitEvent(score, event.id, 2);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const events = result.score.parts[0].measures[0].voices[0].events;
  assert.equal(events.length, 5);
  assert.deepEqual(events.slice(0, 2).map((item) => item.duration), [rat(1, 8), rat(1, 8)]);
  assert.deepEqual(validateScore(result.score), []);
});

test("splitting rejects invalid division counts without mutating the source", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = splitEvent(score, event.id, 1);
  assert.equal(result.ok, false);
  assert.deepEqual(firstEvent(score).duration, rat(1, 4));
  if (!result.ok) assert.equal(result.reason.code, "invalid-subdivision");
});

test("shortening a note creates an adjacent rest and preserves the measure", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = setEventDuration(score, event.id, rat(1, 8));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const events = result.score.parts[0].measures[0].voices[0].events;
  assert.equal(events[0].kind, "notes");
  assert.deepEqual(events[0].duration, rat(1, 8));
  assert.equal(events[1].kind, "rest");
  assert.deepEqual(events[1].duration, rat(1, 8));
  assert.deepEqual(validateScore(result.score), []);
});

test("lengthening a note consumes the adjacent rest and restores the original duration", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const shortened = setEventDuration(score, event.id, rat(1, 8));
  assert.equal(shortened.ok, true);
  if (!shortened.ok) return;
  const lengthened = setEventDuration(shortened.score, event.id, rat(1, 4));
  assert.equal(lengthened.ok, true);
  if (!lengthened.ok) return;
  const events = lengthened.score.parts[0].measures[0].voices[0].events;
  assert.deepEqual(events[0].duration, rat(1, 4));
  assert.equal(events[1].id, "event-1-2");
  assert.deepEqual(validateScore(lengthened.score), []);
});

test("lengthening rejects if the required following space is occupied", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = setEventDuration(score, event.id, rat(1, 2));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason.code, "insufficient-rest");
  assert.deepEqual(firstEvent(score).duration, rat(1, 4));
  assert.deepEqual(validateScore(score), []);
});

test("adding a note into a rest consumes only the requested duration", () => {
  const score = createDemoScore();
  const first = firstEvent(score);
  const shortened = setEventDuration(score, first.id, rat(1, 8));
  assert.equal(shortened.ok, true);
  if (!shortened.ok) return;
  const rest = shortened.score.parts[0].measures[0].voices[0].events[1];
  assert.equal(rest.kind, "rest");
  const added = addNoteToRest(shortened.score, rest.id, parsePitch("G4"), rat(1, 16));
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const inserted = findEvent(added.score, rest.id);
  assert.ok(inserted);
  assert.equal(inserted?.event.kind, "notes");
  const events = added.score.parts[0].measures[0].voices[0].events;
  assert.deepEqual(events[1].duration, rat(1, 16));
  assert.equal(events[2].kind, "rest");
  assert.deepEqual(events[2].duration, rat(1, 16));
  assert.deepEqual(validateScore(added.score), []);
});

test("deleting the only notehead turns the event into a rest of the same duration", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = removeNote(score, firstNoteId(score));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const converted = findEvent(result.score, event.id);
  assert.equal(converted?.event.kind, "rest");
  assert.deepEqual(converted?.event.duration, event.duration);
  assert.deepEqual(validateScore(result.score), []);
});

test("adding a chord tone adds a notehead to the same rhythmic event", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const result = addChordTone(score, event.id, parsePitch("G4"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const updated = findEvent(result.score, event.id);
  assert.equal(updated?.event.kind, "notes");
  if (updated?.event.kind === "notes") assert.equal(updated.event.notes.length, 2);
  assert.deepEqual(validateScore(result.score), []);
});


test("deleting one chord tone preserves the remaining notehead and event duration", () => {
  const score = createDemoScore();
  const event = firstEvent(score);
  const chord = addChordTone(score, event.id, parsePitch("G4"));
  assert.equal(chord.ok, true);
  if (!chord.ok) return;
  const removed = removeNote(chord.score, firstNoteId(score));
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  const remaining = findEvent(removed.score, event.id)?.event;
  assert.equal(remaining?.kind, "notes");
  if (remaining?.kind === "notes") assert.equal(remaining.notes.length, 1);
  assert.deepEqual(remaining?.duration, event.duration);
  assert.deepEqual(validateScore(removed.score), []);
});


test("adding a voice creates a full-measure rest in every measure", () => {
  const score = createDemoScore();
  const result = addVoice(score, "part-guitar");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const part = result.score.parts[0];
  assert.equal(part.measures.length, score.parts[0].measures.length);
  for (const measure of part.measures) {
    assert.equal(measure.voices.length, 2);
    assert.equal(measure.voices[1].events.length, 1);
    assert.equal(measure.voices[1].events[0].kind, "rest");
    assert.deepEqual(measure.voices[1].events[0].duration, rat(1));
  }
  assert.deepEqual(validateScore(result.score), []);
});

test("removing a voice removes the same ordinal from every measure and protects the final voice", () => {
  const score = createDemoScore();
  const added = addVoice(score, "part-guitar");
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const removed = removeVoice(added.score, "part-guitar", 1);
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.ok(removed.score.parts[0].measures.every((measure) => measure.voices.length === 1));
  const lastVoice = removeVoice(removed.score, "part-guitar", 0);
  assert.equal(lastVoice.ok, false);
  if (!lastVoice.ok) assert.equal(lastVoice.reason.code, "last-voice");
  assert.deepEqual(validateScore(removed.score), []);
});

test("adding a part copies the measure map and starts with one complete rest voice", () => {
  const score = createDemoScore();
  const result = addPart(score, { instrument: bassStandard(), name: "Bass" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const added = result.score.parts[1];
  assert.equal(added.name, "Bass");
  assert.equal(added.instrument.name, bassStandard().name);
  assert.notEqual(added.id, score.parts[0].id);
  assert.notEqual(added.instrument.id, bassStandard().id);
  assert.equal(added.measures.length, score.parts[0].measures.length);
  added.measures.forEach((measure, index) => {
    assert.deepEqual(measure.key, score.parts[0].measures[index].key);
    assert.deepEqual(measure.time, score.parts[0].measures[index].time);
    assert.equal(measure.voices.length, 1);
    assert.equal(measure.voices[0].events[0].kind, "rest");
    assert.deepEqual(measure.voices[0].events[0].duration, rat(1));
  });
  assert.deepEqual(validateScore(result.score), []);
});

test("part rename and deletion are immutable and cannot remove the last part", () => {
  const score = createDemoScore();
  const added = addPart(score, { instrument: bassStandard(), name: "Bass" });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const renamed = renamePart(added.score, added.score.parts[1].id, "  Electric Bass  ");
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.equal(renamed.score.parts[1].name, "Electric Bass");
  const removed = removePart(renamed.score, renamed.score.parts[1].id);
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.score.parts.length, 1);
  const last = removePart(removed.score, "part-guitar");
  assert.equal(last.ok, false);
  if (!last.ok) assert.equal(last.reason.code, "last-part");
  assert.deepEqual(validateScore(removed.score), []);
});

test("v1 validation rejects a part whose voice count changes between measures", () => {
  const score = createDemoScore();
  const malformed = {
    ...score,
    parts: [{
      ...score.parts[0],
      measures: score.parts[0].measures.map((measure, index) =>
        index === 1 ? { ...measure, voices: [] } : measure
      ),
    }],
  };
  assert.ok(validateScore(malformed).some((issue) => issue.code === "inconsistent-voice-count"));
});


test("multi-voice v1 parts remain exportable through the alphaTex projection", () => {
  const score = createDemoScore();
  const added = addVoice(score, "part-guitar");
  assert.equal(added.ok, true);
  if (!added.ok) return;
  const projection = exportAlphaTex(added.score, "all");
  assert.ok(projection.tex, projection.report.items.map((item) => item.detail).join("; "));
  assert.deepEqual(validateScore(added.score), []);
});

test("part and voice edits survive strict GS v1 JSON round-trip", () => {
  const score = createDemoScore();
  const withVoice = addVoice(score, "part-guitar");
  assert.equal(withVoice.ok, true);
  if (!withVoice.ok) return;
  const withPart = addPart(withVoice.score, { instrument: bassStandard(), name: "Bass" });
  assert.equal(withPart.ok, true);
  if (!withPart.ok) return;
  const parsed = parseGsJson(serializeGsJson(withPart.score));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.score.parts.length, 2);
  assert.equal(parsed.score.parts[0].measures[0].voices.length, 2);
  assert.equal(parsed.score.parts[1].measures[0].voices.length, 1);
  assert.deepEqual(validateScore(parsed.score), []);
});


test("a first part can be created in an empty score without a demo template", () => {
  const empty: Score = { title: "Untitled", composer: "", parts: [] };
  const result = addPart(empty, { instrument: bassStandard() });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.score.parts.length, 1);
  assert.equal(result.score.parts[0].measures.length, 1);
  assert.equal(result.score.parts[0].measures[0].time.beats, 4);
  assert.equal(result.score.parts[0].measures[0].voices[0].events[0].kind, "rest");
  assert.deepEqual(validateScore(result.score), []);
});
