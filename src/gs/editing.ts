import type { Event, NoteEvent, Part, Score } from "./model.ts";
import type { SpelledPitch } from "./pitch.ts";
import { rat, ratAdd, ratCmp, ratDiv, ratEq, ratSub, type Rational } from "./rational.ts";
import { anchorFromEvent, resolveEvent, type HandAnchor } from "./tab.ts";
import {
  findNote,
  type Audit,
  type OpResult,
  type RejectReason,
} from "./operations.ts";

export type EventLocation = {
  partIndex: number;
  measureIndex: number;
  voiceIndex: number;
  eventIndex: number;
  part: Part;
  event: Event;
};

/** Find an event by its stable ID without exposing renderer-specific objects. */
export function findEvent(score: Score, eventId: string): EventLocation | null {
  for (let partIndex = 0; partIndex < score.parts.length; partIndex += 1) {
    const part = score.parts[partIndex];
    for (let measureIndex = 0; measureIndex < part.measures.length; measureIndex += 1) {
      const measure = part.measures[measureIndex];
      for (let voiceIndex = 0; voiceIndex < measure.voices.length; voiceIndex += 1) {
        const voice = measure.voices[voiceIndex];
        for (let eventIndex = 0; eventIndex < voice.events.length; eventIndex += 1) {
          const event = voice.events[eventIndex];
          if (event.id === eventId) {
            return { partIndex, measureIndex, voiceIndex, eventIndex, part, event };
          }
        }
      }
    }
  }
  return null;
}

function allIds(score: Score): Set<string> {
  const ids = new Set<string>();
  for (const part of score.parts) {
    ids.add(part.id);
    ids.add(part.instrument.id);
    for (const string of part.instrument.strings) ids.add(string.id);
    for (const measure of part.measures) {
      ids.add(measure.id);
      for (const voice of measure.voices) {
        ids.add(voice.id);
        for (const event of voice.events) {
          ids.add(event.id);
          if (event.kind === "notes") {
            for (const note of event.notes) ids.add(note.id);
          }
        }
      }
    }
  }
  return ids;
}

function uniqueId(used: Set<string>, base: string): string {
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = base + "-" + suffix;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function success(
  op: string,
  summary: string,
  score: Score,
  pitchChanged = false,
  positionChanged = false,
): OpResult {
  const audit: Audit = { op, summary, pitchChanged, positionChanged, rejected: false };
  return { ok: true, score, audit };
}

function failure(op: string, reason: RejectReason, summary: string): OpResult {
  const audit: Audit = {
    op,
    summary,
    pitchChanged: false,
    positionChanged: false,
    rejected: true,
  };
  return { ok: false, reason, audit };
}

function positiveRational(value: Rational): Rational | null {
  if (
    !Number.isSafeInteger(value.num) ||
    !Number.isSafeInteger(value.den) ||
    value.num <= 0 ||
    value.den <= 0
  ) return null;
  try {
    const normalized = rat(value.num, value.den);
    return normalized.num === value.num && normalized.den === value.den ? normalized : null;
  } catch {
    return null;
  }
}

function rationalText(value: Rational): string {
  return value.num + "/" + value.den;
}

function replaceEvents(score: Score, location: EventLocation, events: Event[]): Score {
  const parts = score.parts.slice();
  const measures = location.part.measures.slice();
  const measure = measures[location.measureIndex];
  const voices = measure.voices.slice();
  const voice = voices[location.voiceIndex];
  voices[location.voiceIndex] = { ...voice, events };
  measures[location.measureIndex] = { ...measure, voices };
  parts[location.partIndex] = { ...location.part, measures };
  return { ...score, parts };
}

function anchorBefore(
  part: Part,
  measureIndex: number,
  voiceIndex: number,
  eventIndex: number,
): HandAnchor {
  let anchor: HandAnchor = null;
  for (let currentMeasure = 0; currentMeasure <= measureIndex; currentMeasure += 1) {
    const voice = part.measures[currentMeasure]?.voices[voiceIndex];
    if (!voice) continue;
    const end = currentMeasure === measureIndex ? eventIndex : voice.events.length;
    for (let currentEvent = 0; currentEvent < end; currentEvent += 1) {
      const event = voice.events[currentEvent];
      if (event.kind !== "notes") continue;
      const next = anchorFromEvent(event);
      if (next) anchor = next;
    }
  }
  return anchor;
}

/**
 * Split a note/chord or rest into equal-duration sequential events.
 * The first segment retains the original IDs; generated segments get fresh IDs.
 */
export function splitEvent(score: Score, eventId: string, divisions: number): OpResult {
  const op = "split-event";
  const location = findEvent(score, eventId);
  if (!location) {
    return failure(op, { code: "unknown-event" }, "找不到要拆分的节奏事件。");
  }
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 16) {
    return failure(
      op,
      { code: "invalid-subdivision", divisions },
      "拆分次数必须是 2 到 16 之间的整数。",
    );
  }

  let segmentDuration: Rational;
  try {
    segmentDuration = ratDiv(location.event.duration, rat(divisions));
  } catch {
    return failure(op, { code: "invalid-duration" }, "当前时值无法在安全整数范围内精确拆分。");
  }
  if (!positiveRational(segmentDuration)) {
    return failure(op, { code: "invalid-duration" }, "拆分后时值不是有效的正有理数。");
  }

  const used = allIds(score);
  const segments: Event[] = [];
  for (let index = 0; index < divisions; index += 1) {
    const eventSegmentId = index === 0
      ? location.event.id
      : uniqueId(used, location.event.id + "-split-" + (index + 1));
    if (location.event.kind === "rest") {
      segments.push({
        kind: "rest",
        id: eventSegmentId,
        duration: segmentDuration,
      });
      continue;
    }

    const notes = index === 0
      ? location.event.notes
      : location.event.notes.map((note) => ({
          ...note,
          id: uniqueId(used, note.id + "-split-" + (index + 1)),
        }));
    segments.push({
      kind: "notes",
      id: eventSegmentId,
      duration: segmentDuration,
      notes,
    });
  }

  const current = location.part.measures[location.measureIndex].voices[location.voiceIndex].events;
  const events = current.slice();
  events.splice(location.eventIndex, 1, ...segments);
  return success(
    op,
    "已将事件拆分为 " + divisions + " 个等长片段，每段 " + rationalText(segmentDuration) + "。",
    replaceEvents(score, location, events),
  );
}

/**
 * Change a note event's duration without moving later events:
 * shortening creates/extends the next rest; lengthening consumes adjacent rests.
 */
export function setEventDuration(
  score: Score,
  eventId: string,
  requestedDuration: Rational,
): OpResult {
  const op = "set-event-duration";
  const location = findEvent(score, eventId);
  if (!location) {
    return failure(op, { code: "unknown-event" }, "找不到要修改时值的节奏事件。");
  }
  if (location.event.kind !== "notes") {
    return failure(op, { code: "not-note-event" }, "目前只能直接修改音符事件的时值。");
  }
  const nextDuration = positiveRational(requestedDuration);
  if (!nextDuration) {
    return failure(op, { code: "invalid-duration" }, "时值必须是规范化的正有理数。");
  }
  if (ratEq(nextDuration, location.event.duration)) {
    return success(op, "音符时值没有变化。", score);
  }

  const events = location.part.measures[location.measureIndex].voices[location.voiceIndex].events.slice();
  const previousDuration = location.event.duration;
  events[location.eventIndex] = { ...location.event, duration: nextDuration };

  if (ratCmp(nextDuration, previousDuration) < 0) {
    const released = ratSub(previousDuration, nextDuration);
    const following = events[location.eventIndex + 1];
    if (following?.kind === "rest") {
      events[location.eventIndex + 1] = {
        ...following,
        duration: ratAdd(following.duration, released),
      };
    } else {
      const used = allIds(score);
      const restId = uniqueId(used, location.event.id + "-rest");
      events.splice(location.eventIndex + 1, 0, {
        kind: "rest",
        id: restId,
        duration: released,
      });
    }
  } else {
    let remaining = ratSub(nextDuration, previousDuration);
    let available = rat(0);
    const firstFollowingIndex = location.eventIndex + 1;
    const cursor = firstFollowingIndex;
    while (ratCmp(remaining, rat(0)) > 0 && events[cursor]?.kind === "rest") {
      const rest = events[cursor] as Extract<Event, { kind: "rest" }>;
      if (ratCmp(rest.duration, remaining) <= 0) {
        remaining = ratSub(remaining, rest.duration);
        available = ratAdd(available, rest.duration);
        events.splice(cursor, 1);
      } else {
        events[cursor] = { ...rest, duration: ratSub(rest.duration, remaining) };
        available = ratAdd(available, remaining);
        remaining = rat(0);
      }
    }
    if (ratCmp(remaining, rat(0)) > 0) {
      return failure(
        op,
        {
          code: "insufficient-rest",
          needed: rationalText(ratSub(nextDuration, previousDuration)),
          available: rationalText(available),
        },
        "后方连续休止符不足：需要 " + rationalText(ratSub(nextDuration, previousDuration)) +
          "，只有 " + rationalText(available) + "。",
      );
    }
  }

  return success(
    op,
    "音符时值已改为 " + rationalText(nextDuration) + "，后续事件的起始位置保持不变。",
    replaceEvents(score, location, events),
  );
}

/** Replace a rest with a note, retaining any unused duration as a following rest. */
export function addNoteToRest(
  score: Score,
  eventId: string,
  pitch: SpelledPitch,
  requestedDuration?: Rational,
): OpResult {
  const op = "add-note-to-rest";
  const location = findEvent(score, eventId);
  if (!location) {
    return failure(op, { code: "unknown-event" }, "找不到要填入音符的节奏事件。");
  }
  if (location.event.kind !== "rest") {
    return failure(op, { code: "not-rest" }, "只有选中休止符时才能在该位置添加音符。");
  }

  const noteDuration = positiveRational(requestedDuration ?? location.event.duration);
  if (!noteDuration) {
    return failure(op, { code: "invalid-duration" }, "新音符时值必须是规范化的正有理数。");
  }
  if (ratCmp(noteDuration, location.event.duration) > 0) {
    return failure(
      op,
      {
        code: "insufficient-rest",
        needed: rationalText(noteDuration),
        available: rationalText(location.event.duration),
      },
      "音符需要 " + rationalText(noteDuration) + "，当前休止符只有 " +
        rationalText(location.event.duration) + "。",
    );
  }

  const used = allIds(score);
  const noteId = uniqueId(used, location.event.id + "-note");
  const noteEvent: NoteEvent = {
    kind: "notes",
    id: location.event.id,
    duration: noteDuration,
    notes: [{ id: noteId, pitch }],
  };
  const anchor = anchorBefore(
    location.part,
    location.measureIndex,
    location.voiceIndex,
    location.eventIndex,
  );
  const resolved = resolveEvent(location.part.instrument, noteEvent, anchor);
  const replacement: Event[] = [resolved];
  const remaining = ratSub(location.event.duration, noteDuration);
  if (ratCmp(remaining, rat(0)) > 0) {
    replacement.push({
      kind: "rest",
      id: uniqueId(used, location.event.id + "-remainder"),
      duration: remaining,
    });
  }

  const events = location.part.measures[location.measureIndex].voices[location.voiceIndex].events.slice();
  events.splice(location.eventIndex, 1, ...replacement);
  return success(
    op,
    "已在休止符位置加入 " + rationalText(noteDuration) + " 的音符。",
    replaceEvents(score, location, events),
    true,
    true,
  );
}

/** Remove one notehead; deleting the last notehead turns its event into a rest. */
export function removeNote(score: Score, noteId: string): OpResult {
  const op = "remove-note";
  const location = findNote(score, noteId);
  if (!location) {
    return failure(op, { code: "unknown-note" }, "找不到要删除的音符。");
  }

  const events = location.part.measures[location.measureIndex].voices[location.voiceIndex].events.slice();
  if (location.event.notes.length === 1) {
    events[location.eventIndex] = {
      kind: "rest",
      id: location.event.id,
      duration: location.event.duration,
    };
  } else {
    const remainingNotes = location.event.notes.filter((note) => note.id !== noteId);
    const anchor = anchorBefore(
      location.part,
      location.measureIndex,
      location.voiceIndex,
      location.eventIndex,
    );
    events[location.eventIndex] = resolveEvent(
      location.part.instrument,
      { ...location.event, notes: remainingNotes },
      anchor,
    );
  }
  return success(
    op,
    location.event.notes.length === 1
      ? "已删除音符，并将原时值保留为休止符。"
      : "已从和弦中删除选中的音符。",
    replaceEvents(score, {
      partIndex: location.partIndex,
      measureIndex: location.measureIndex,
      voiceIndex: location.voiceIndex,
      eventIndex: location.eventIndex,
      part: location.part,
      event: location.event,
    }, events),
    true,
    true,
  );
}

/** Add another notehead to an event, creating a chord without duplicating rhythm. */
export function addChordTone(
  score: Score,
  eventId: string,
  pitch: SpelledPitch,
): OpResult {
  const op = "add-chord-tone";
  const location = findEvent(score, eventId);
  if (!location) {
    return failure(op, { code: "unknown-event" }, "找不到要扩展的音符事件。");
  }
  if (location.event.kind !== "notes") {
    return failure(op, { code: "not-note-event" }, "只能向音符事件添加和弦音。");
  }

  const used = allIds(score);
  const noteId = uniqueId(used, location.event.id + "-note");
  const anchor = anchorBefore(
    location.part,
    location.measureIndex,
    location.voiceIndex,
    location.eventIndex,
  );
  const nextEvent = resolveEvent(
    location.part.instrument,
    { ...location.event, notes: [...location.event.notes, { id: noteId, pitch }] },
    anchor,
  );
  const events = location.part.measures[location.measureIndex].voices[location.voiceIndex].events.slice();
  events[location.eventIndex] = nextEvent;
  return success(
    op,
    "已向当前音符事件添加和弦音。",
    replaceEvents(score, location, events),
    true,
    true,
  );
}
