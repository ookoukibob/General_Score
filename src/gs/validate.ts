import type { Score } from "./model.ts";
import { midiOf } from "./pitch.ts";
import { measureLength, ratAdd, ratCmp, ratEq } from "./rational.ts";
import { fingeringSounds, stringById } from "./tab.ts";

export type ScoreIssue = { path: string; code: string; detail: string };

function pitchIsValid(pitch: { step: number; alter: number; octave: number }): boolean {
  return (
    Number.isSafeInteger(pitch.step) &&
    pitch.step >= 0 &&
    pitch.step <= 6 &&
    Number.isSafeInteger(pitch.alter) &&
    pitch.alter >= -2 &&
    pitch.alter <= 2 &&
    Number.isSafeInteger(pitch.octave)
  );
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

export function validateScore(score: Score): ScoreIssue[] {
  const issues: ScoreIssue[] = [];
  const ids = new Set<string>();
  function claim(id: string, path: string) {
    if (ids.has(id)) issues.push({ path, code: "duplicate-id", detail: id });
    ids.add(id);
  }
  score.parts.forEach((part, partIndex) => {
    const path = `/parts/${partIndex}`;
    claim(part.id, path);
    claim(part.instrument.id, `${path}/instrument`);
    const stringIds = new Set<string>();
    const displayOrders = new Set<number>();
    for (const string of part.instrument.strings) {
      if (!string.id) issues.push({ path, code: "empty-string-id", detail: "String ID must not be empty." });
      if (stringIds.has(string.id)) issues.push({ path, code: "duplicate-string", detail: string.id });
      stringIds.add(string.id);
      if (!Number.isSafeInteger(string.fretCount) || string.fretCount < 0) {
        issues.push({ path, code: "bad-fret-count", detail: `${string.id}: ${string.fretCount}` });
      }
      if (!pitchIsValid(string.open)) {
        issues.push({ path, code: "invalid-open-pitch", detail: string.id });
      }
      if (!Number.isInteger(string.displayOrder) || string.displayOrder < 0 || displayOrders.has(string.displayOrder)) {
        issues.push({ path, code: "bad-string-display-order", detail: `${string.id}: ${string.displayOrder}` });
      }
      displayOrders.add(string.displayOrder);
    }
    if (!["G", "F", "C"].includes(part.clef.sign)) {
      issues.push({ path, code: "invalid-clef-sign", detail: String(part.clef.sign) });
    }
    if (!Number.isInteger(part.clef.line) || part.clef.line < 1 || part.clef.line > 5) {
      issues.push({ path, code: "invalid-clef-line", detail: `${part.clef.sign}:${part.clef.line}` });
    }
    if (!Number.isSafeInteger(part.jianpu.referenceOctave)) {
      issues.push({ path, code: "invalid-jianpu-reference-octave", detail: String(part.jianpu.referenceOctave) });
    }
    if (part.jianpu.policy.kind === "fixed-do" && !pitchIsValid(part.jianpu.policy.tonic)) {
      issues.push({ path, code: "invalid-jianpu-tonic", detail: "fixed-do tonic is not a valid v1 pitch." });
    }
    part.measures.forEach((measure, measureIndex) => {
      const measurePath = `${path}/measures/${measureIndex}`;
      claim(measure.id, measurePath);
      if (!Number.isSafeInteger(measure.key.fifths) || measure.key.fifths < -7 || measure.key.fifths > 7) {
        issues.push({ path: measurePath, code: "fifths-out-of-range", detail: String(measure.key.fifths) });
      }
      if (measure.key.mode !== "major" && measure.key.mode !== "minor") {
        issues.push({ path: measurePath, code: "invalid-key-mode", detail: String(measure.key.mode) });
      }
      const validTime =
        Number.isSafeInteger(measure.time.beats) &&
        measure.time.beats > 0 &&
        Number.isSafeInteger(measure.time.beatUnit) &&
        measure.time.beatUnit > 0;
      if (!validTime) {
        issues.push({ path: measurePath, code: "invalid-time-signature", detail: `${measure.time.beats}/${measure.time.beatUnit}` });
      }
      const expected = validTime ? measureLength(measure.time.beats, measure.time.beatUnit) : null;
      if (measureIndex > 0) {
        const expectedVoices = part.measures[0]?.voices.length ?? 0;
        if (measure.voices.length !== expectedVoices) {
          issues.push({
            path: measurePath + "/voices",
            code: "inconsistent-voice-count",
            detail: "Every v1 measure in a part must contain the same number of voices.",
          });
        }
      }
      measure.voices.forEach((voice, voiceIndex) => {
        claim(voice.id, `${measurePath}/voices/${voiceIndex}`);
        let cursor = { num: 0, den: 1 };
        for (const event of voice.events) {
          const durationValid =
            Number.isSafeInteger(event.duration.num) &&
            Number.isSafeInteger(event.duration.den) &&
            event.duration.den > 0 &&
            event.duration.num > 0 &&
            gcd(event.duration.num, event.duration.den) === 1;
          if (durationValid) {
            try {
              cursor = ratAdd(cursor, event.duration);
            } catch {
              issues.push({
                path: event.id,
                code: "duration-overflow",
                detail: "累加事件时值超出精确有理数的安全整数范围。",
              });
            }
          } else {
            issues.push({
              path: event.id,
              code: "invalid-event-duration",
              detail: `${event.duration.num}/${event.duration.den}`,
            });
          }
          claim(event.id, measurePath);
          if (event.kind !== "notes") continue;
          const used = new Set<string>();
          if (event.notes.length === 0) {
            issues.push({ path: event.id, code: "empty-note-event", detail: "A note event must contain at least one notehead." });
          }
          for (const note of event.notes) {
            claim(note.id, `${measurePath}/${note.id}`);
            if (!pitchIsValid(note.pitch)) {
              issues.push({ path: note.id, code: "invalid-pitch", detail: JSON.stringify(note.pitch) });
              continue;
            }
            if (!note.fingering) continue;
            const string = stringById(part.instrument, note.fingering.stringId);
            if (!string) {
              issues.push({ path: note.id, code: "fingering-unknown-string", detail: note.fingering.stringId });
              continue;
            }
            if (used.has(note.fingering.stringId)) {
              issues.push({ path: note.id, code: "string-double-booked", detail: note.fingering.stringId });
            }
            used.add(note.fingering.stringId);
            if (!fingeringSounds(part.instrument, note.pitch, note.fingering)) {
              issues.push({
                path: note.id,
                code: "fingering-pitch-mismatch",
                detail: `MIDI ${midiOf(note.pitch)} vs fret ${note.fingering.fret}`,
              });
            }
          }
        }
        if (expected && !ratEq(cursor, expected) && ratCmp(cursor, expected) !== 0) {
          issues.push({
            path: `${measurePath}/voices/${voiceIndex}`,
            code: "measure-duration",
            detail: `${cursor.num}/${cursor.den} ≠ ${expected.num}/${expected.den}`,
          });
        }
      });
    });
  });
  return issues;
}
