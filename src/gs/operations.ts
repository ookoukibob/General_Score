import type {
  Fingering,
  JianpuDirective,
  NoteEvent,
  Notehead,
  Part,
  Score,
  StringInstrument,
  Voice,
} from "./model.ts";
import { midiOf, spellEqual, spellNear, soundingEqual, type AccidentalPreference, type SpelledPitch } from "./pitch.ts";
import {
  anchorFromEvent,
  candidatesFor,
  fingeringSounds,
  resolveEvent,
  soundingMidi,
  stringById,
  type FingeringCandidate,
  type HandAnchor,
} from "./tab.ts";

export type RejectReason =
  | { code: "unknown-note" }
  | { code: "unknown-string" }
  | { code: "unknown-part" }
  | { code: "fret-out-of-range"; fret: number; fretCount: number }
  | { code: "would-change-pitch"; currentMidi: number; requestedMidi: number }
  | { code: "string-already-used" }
  | { code: "locked-string-cannot-sound"; neededFret: number; fretCount: number }
  | { code: "not-enharmonic" }
  | { code: "invalid-fret-count"; fretCount: number }
  | { code: "invalid-fret"; fret: number }
  | { code: "unknown-event" }
  | { code: "not-rest" }
  | { code: "not-note-event" }
  | { code: "invalid-subdivision"; divisions: number }
  | { code: "invalid-duration" }
  | { code: "insufficient-rest"; needed: string; available: string }
  | { code: "empty-part-name" }
  | { code: "last-part" }
  | { code: "last-voice" }
  | { code: "unknown-voice"; voiceIndex: number }
  | { code: "empty-part" }
  | { code: "inconsistent-voice-count" };

export type Audit = {
  op: string;
  summary: string;
  pitchChanged: boolean;
  positionChanged: boolean;
  rejected: boolean;
};

export type OpResult = { ok: true; score: Score; audit: Audit } | { ok: false; reason: RejectReason; audit: Audit };

export type NoteLocation = {
  partIndex: number;
  measureIndex: number;
  voiceIndex: number;
  eventIndex: number;
  noteIndex: number;
  part: Part;
  event: NoteEvent;
  note: Notehead;
};

export function findNote(score: Score, noteId: string): NoteLocation | null {
  for (let partIndex = 0; partIndex < score.parts.length; partIndex += 1) {
    const part = score.parts[partIndex];
    for (let measureIndex = 0; measureIndex < part.measures.length; measureIndex += 1) {
      const measure = part.measures[measureIndex];
      for (let voiceIndex = 0; voiceIndex < measure.voices.length; voiceIndex += 1) {
        const voice = measure.voices[voiceIndex];
        for (let eventIndex = 0; eventIndex < voice.events.length; eventIndex += 1) {
          const event = voice.events[eventIndex];
          if (event.kind !== "notes") continue;
          const noteIndex = event.notes.findIndex((note) => note.id === noteId);
          if (noteIndex >= 0) {
            return { partIndex, measureIndex, voiceIndex, eventIndex, noteIndex, part, event, note: event.notes[noteIndex] };
          }
        }
      }
    }
  }
  return null;
}

export function describeReject(reason: RejectReason): string {
  switch (reason.code) {
    case "unknown-note":
      return "找不到这个音。";
    case "unknown-string":
      return "这件乐器上没有这根弦。";
    case "unknown-part":
      return "找不到这个声部。";
    case "fret-out-of-range":
      return `品位 ${reason.fret} 超出这根弦的 0–${reason.fretCount}。`;
    case "would-change-pitch":
      return `这个品位发出 MIDI ${reason.requestedMidi}，当前音高是 MIDI ${reason.currentMidi}。只换把位已被拒绝，乐谱没有改。`;
    case "string-already-used":
      return "同一和弦里这根弦已经有音。";
    case "locked-string-cannot-sound":
      return `音被锁在这根弦上，但新音高需要第 ${reason.neededFret} 品（合法范围 0–${reason.fretCount}）。没有自动换弦。`;
    case "not-enharmonic":
      return "等音改写要求发音不变。";
    case "invalid-fret-count":
      return `品数必须是非负整数，收到：${reason.fretCount}。`;
    case "invalid-fret":
      return `品位必须是非负整数，收到：${reason.fret}。`;
    case "unknown-event":
      return "找不到这个节奏事件。";
    case "not-rest":
      return "当前事件不是休止符。";
    case "not-note-event":
      return "当前事件不是可编辑的音符事件。";
    case "invalid-subdivision":
      return "拆分次数必须是 2 到 16 之间的整数。";
    case "invalid-duration":
      return "时值必须是安全范围内规范化的正有理数。";
    case "insufficient-rest":
      return `后方休止符不足：需要 ${reason.needed}，可用 ${reason.available}。`;
    case "empty-part-name":
      return "声部名称不能为空。";
    case "last-part":
      return "乐谱至少需要保留一个声部。";
    case "last-voice":
      return "每个乐器至少需要保留一个声部。";
    case "unknown-voice":
      return "找不到这个声部。";
    case "empty-part":
      return "该乐器还没有小节，无法创建完整声部。";
    case "inconsistent-voice-count":
      return "各小节的声部数量不一致，无法安全修改。";
    default:
      return "操作被拒绝。";
  }
}

function reject(op: string, reason: RejectReason): OpResult {
  return {
    ok: false,
    reason,
    audit: { op, summary: describeReject(reason), pitchChanged: false, positionChanged: false, rejected: true },
  };
}

function succeed(op: string, summary: string, score: Score, pitchChanged: boolean, positionChanged: boolean): OpResult {
  return { ok: true, score, audit: { op, summary, pitchChanged, positionChanged, rejected: false } };
}

function mapPart(score: Score, partIndex: number, part: Part): Score {
  const parts = score.parts.slice();
  parts[partIndex] = part;
  return { ...score, parts };
}

function mapVoice(part: Part, measureIndex: number, voiceIndex: number, voice: Voice): Part {
  const measures = part.measures.slice();
  const measure = measures[measureIndex];
  const voices = measure.voices.slice();
  voices[voiceIndex] = voice;
  measures[measureIndex] = { ...measure, voices };
  return { ...part, measures };
}

function replaceEvent(score: Score, where: NoteLocation, event: NoteEvent): Score {
  const events = where.part.measures[where.measureIndex].voices[where.voiceIndex].events.slice();
  events[where.eventIndex] = event;
  const voice = { ...where.part.measures[where.measureIndex].voices[where.voiceIndex], events };
  return mapPart(score, where.partIndex, mapVoice(where.part, where.measureIndex, where.voiceIndex, voice));
}

export function anchorBefore(score: Score, where: NoteLocation): HandAnchor {
  let anchor: HandAnchor = null;
  const { part } = where;
  for (let measureIndex = 0; measureIndex <= where.measureIndex; measureIndex += 1) {
    const voice = part.measures[measureIndex].voices[where.voiceIndex];
    if (!voice) break;
    const last = measureIndex === where.measureIndex ? where.eventIndex : voice.events.length;
    for (let eventIndex = 0; eventIndex < last; eventIndex += 1) {
      const event = voice.events[eventIndex];
      if (event.kind !== "notes") continue;
      const next = anchorFromEvent(event);
      if (next) anchor = next;
    }
  }
  return anchor;
}

function siblingBlocks(event: NoteEvent, noteId: string): Set<string> {
  const blocked = new Set<string>();
  for (const note of event.notes) {
    if (note.id !== noteId && note.fingering) blocked.add(note.fingering.stringId);
  }
  return blocked;
}

export function listCandidates(score: Score, noteId: string): FingeringCandidate[] {
  const where = findNote(score, noteId);
  if (!where) return [];
  return candidatesFor(where.part.instrument, where.note.pitch, anchorBefore(score, where), siblingBlocks(where.event, noteId));
}

function reseatEvent(score: Score, where: NoteLocation, event: NoteEvent): NoteEvent {
  return resolveEvent(where.part.instrument, event, anchorBefore(score, where));
}

export function moveFingering(score: Score, noteId: string, stringId: string, fret: number): OpResult {
  const op = "move-fingering";
  const where = findNote(score, noteId);
  if (!where) return reject(op, { code: "unknown-note" });
  const string = stringById(where.part.instrument, stringId);
  if (!string) return reject(op, { code: "unknown-string" });
  if (!Number.isInteger(fret)) return reject(op, { code: "invalid-fret", fret });
  if (fret < 0 || fret > string.fretCount) return reject(op, { code: "fret-out-of-range", fret, fretCount: string.fretCount });
  const requestedMidi = soundingMidi(string.open, fret);
  const currentMidi = midiOf(where.note.pitch);
  if (requestedMidi !== currentMidi) return reject(op, { code: "would-change-pitch", currentMidi, requestedMidi });
  if (siblingBlocks(where.event, noteId).has(stringId)) return reject(op, { code: "string-already-used" });
  const fingering: Fingering = { stringId, fret, lock: "position" };
  const notes = where.event.notes.slice();
  notes[where.noteIndex] = { ...where.note, fingering };
  return succeed(
    op,
    `只换把位：${stringId} 第 ${fret} 品，音高仍是 MIDI ${currentMidi}，并锁定位。`,
    replaceEvent(score, where, { ...where.event, notes }),
    false,
    true,
  );
}

export function setPitch(score: Score, noteId: string, pitch: SpelledPitch): OpResult {
  const op = "set-pitch";
  const where = findNote(score, noteId);
  if (!where) return reject(op, { code: "unknown-note" });
  const previous = where.note.pitch;
  if (spellEqual(previous, pitch)) {
    return succeed(op, "音高没有变化。", score, false, false);
  }
  const locked = where.note.fingering?.lock === "position" ? where.note.fingering : undefined;
  if (locked) {
    const string = stringById(where.part.instrument, locked.stringId);
    if (!string) return reject(op, { code: "unknown-string" });
    if (siblingBlocks(where.event, noteId).has(locked.stringId)) {
      return reject(op, { code: "string-already-used" });
    }
    const neededFret = midiOf(pitch) - midiOf(string.open);
    if (!Number.isInteger(neededFret) || neededFret < 0 || neededFret > string.fretCount) {
      return reject(op, { code: "locked-string-cannot-sound", neededFret, fretCount: string.fretCount });
    }
    const notes = where.event.notes.slice();
    notes[where.noteIndex] = { ...where.note, pitch, fingering: { ...locked, fret: neededFret } };
    return succeed(
      op,
      `改音高为 MIDI ${midiOf(pitch)}。弦锁定不变，品位改为 ${neededFret}。`,
      replaceEvent(score, where, { ...where.event, notes }),
      true,
      neededFret !== locked.fret,
    );
  }
  const notes = where.event.notes.slice();
  notes[where.noteIndex] = { ...where.note, pitch, fingering: undefined };
  const event = reseatEvent(score, where, { ...where.event, notes });
  return succeed(op, `改音高为 MIDI ${midiOf(pitch)}，并在未锁定的弦上重算品位。`, replaceEvent(score, where, event), true, true);
}

/**
 * The only operation allowed to let a fret choice change sounding pitch.
 * If the fret already sounds the current pitch, it is recorded as a position-only move.
 */
export function applySoundingPosition(
  score: Score,
  noteId: string,
  stringId: string,
  fret: number,
  preference?: AccidentalPreference,
): OpResult {
  const where = findNote(score, noteId);
  if (!where) return reject("apply-sounding-position", { code: "unknown-note" });
  const string = stringById(where.part.instrument, stringId);
  if (!string) return reject("apply-sounding-position", { code: "unknown-string" });
  if (!Number.isInteger(fret)) return reject("apply-sounding-position", { code: "invalid-fret", fret });
  if (fret < 0 || fret > string.fretCount) {
    return reject("apply-sounding-position", { code: "fret-out-of-range", fret, fretCount: string.fretCount });
  }
  const requested = soundingMidi(string.open, fret);
  if (requested === midiOf(where.note.pitch)) return moveFingering(score, noteId, stringId, fret);
  if (siblingBlocks(where.event, noteId).has(stringId)) return reject("apply-sounding-position", { code: "string-already-used" });
  const pitch = preference
    ? spellNear({ ...where.note.pitch, alter: preference === "flat" ? -1 : 1 }, requested)
    : spellNear(where.note.pitch, requested);
  const notes = where.event.notes.slice();
  notes[where.noteIndex] = { ...where.note, pitch, fingering: { stringId, fret, lock: "position" } };
  return succeed(
    "apply-sounding-position",
    `按品位改音高：MIDI ${midiOf(where.note.pitch)} → ${requested}，并锁在 ${stringId} 第 ${fret} 品。`,
    replaceEvent(score, where, { ...where.event, notes }),
    true,
    true,
  );
}

export function respell(score: Score, noteId: string, pitch: SpelledPitch): OpResult {
  const op = "respell";
  const where = findNote(score, noteId);
  if (!where) return reject(op, { code: "unknown-note" });
  if (!soundingEqual(where.note.pitch, pitch) || spellEqual(where.note.pitch, pitch)) {
    return reject(op, { code: "not-enharmonic" });
  }
  const notes = where.event.notes.slice();
  notes[where.noteIndex] = { ...where.note, pitch };
  return succeed(op, "等音改写：发音和指法都没变，只改了记谱拼写。", replaceEvent(score, where, { ...where.event, notes }), false, false);
}

export function resolveAutoFingerings(score: Score): Score {
  return {
    ...score,
    parts: score.parts.map((part) => {
      const anchors: HandAnchor[] = [];
      return {
        ...part,
        measures: part.measures.map((measure) => ({
          ...measure,
          voices: measure.voices.map((voice, voiceIndex) => {
            let anchor = anchors[voiceIndex] ?? null;
            const events = voice.events.map((event) => {
              if (event.kind !== "notes") return event;
              const resolved = resolveEvent(part.instrument, event, anchor);
              const next = anchorFromEvent(resolved);
              if (next) anchor = next;
              return resolved;
            });
            anchors[voiceIndex] = anchor;
            return { ...voice, events };
          }),
        })),
      };
    }),
  };
}

function invalidateString(part: Part, stringId: string | null): Part {
  return {
    ...part,
    measures: part.measures.map((measure) => ({
      ...measure,
      voices: measure.voices.map((voice) => ({
        ...voice,
        events: voice.events.map((event) => {
          if (event.kind !== "notes") return event;
          return {
            ...event,
            notes: event.notes.map((note) => {
              if (!note.fingering) return note;
              if (stringId !== null && note.fingering.stringId !== stringId) return note;
              if (stringId === null) return { ...note, fingering: undefined };
              if (!fingeringSounds(part.instrument, note.pitch, note.fingering)) {
                return { ...note, fingering: undefined };
              }
              return note;
            }),
          };
        }),
      })),
    })),
  };
}

function withInstrument(
  score: Score,
  partIndex: number,
  instrument: StringInstrument,
  summary: string,
  preserveExistingFingerings = false,
): OpResult {
  const part = score.parts[partIndex];
  if (!part) return reject("retune", { code: "unknown-part" });
  const staged = { ...part, instrument };
  const prepared = preserveExistingFingerings ? staged : invalidateString(staged, null);
  const next = resolveAutoFingerings(mapPart(score, partIndex, prepared));
  return succeed("retune", summary, next, false, true);
}

export function replaceInstrument(score: Score, partId: string, instrument: StringInstrument): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  return withInstrument(score, partIndex, instrument, `换了乐器“${instrument.name}”。音符音高未改，指法按新弦重算。`);
}

export function updateString(
  score: Score,
  partId: string,
  stringId: string,
  patch: { open?: SpelledPitch; fretCount?: number },
): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  const part = score.parts[partIndex];
  if (!part) return reject("retune", { code: "unknown-part" });
  if (!stringById(part.instrument, stringId)) return reject("retune", { code: "unknown-string" });
  if (patch.fretCount !== undefined && (!Number.isInteger(patch.fretCount) || patch.fretCount < 0)) {
    return reject("retune", { code: "invalid-fret-count", fretCount: patch.fretCount });
  }
  const instrument: StringInstrument = {
    ...part.instrument,
    strings: part.instrument.strings.map((string) =>
      string.id === stringId ? { ...string, open: patch.open ?? string.open, fretCount: patch.fretCount ?? string.fretCount } : string,
    ),
  };
  const staged = { ...part, instrument };
  const cleared = invalidateString(staged, stringId);
  const next = resolveAutoFingerings(mapPart(score, partIndex, cleared));
  return succeed("retune", "改了空弦或品数。音符音高未改；对不上的指法已作废并重算，没有把品位解释成新音高。", next, false, true);
}

export function addString(score: Score, partId: string, open: SpelledPitch, fretCount: number): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  const part = score.parts[partIndex];
  if (!part) return reject("retune", { code: "unknown-part" });
  if (!Number.isInteger(fretCount) || fretCount < 0) {
    return reject("retune", { code: "invalid-fret-count", fretCount });
  }
  const used = new Set(part.instrument.strings.map((string) => string.id));
  let n = part.instrument.strings.length + 1;
  while (used.has(`s${n}`)) n += 1;
  const displayOrder = part.instrument.strings.reduce((max, string) => Math.max(max, string.displayOrder), -1) + 1;
  const instrument: StringInstrument = {
    ...part.instrument,
    strings: [...part.instrument.strings, { id: `s${n}`, displayOrder, open, fretCount }],
  };
  return withInstrument(score, partIndex, instrument, "加了一根弦。音高未改，自动指法重算。", true);
}

export function removeString(score: Score, partId: string, stringId: string): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  const part = score.parts[partIndex];
  if (!part) return reject("retune", { code: "unknown-part" });
  if (!stringById(part.instrument, stringId)) return reject("retune", { code: "unknown-string" });
  const instrument: StringInstrument = {
    ...part.instrument,
    strings: part.instrument.strings.filter((string) => string.id !== stringId),
  };
  const staged = invalidateString({ ...part, instrument }, stringId);
  const next = resolveAutoFingerings(mapPart(score, partIndex, { ...staged, instrument }));
  return succeed("retune", "删了一根弦。原来在这根弦上的音保留音高，指法改到别的弦或标成无法演奏。", next, false, true);
}

export function moveString(score: Score, partId: string, stringId: string, direction: -1 | 1): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  const part = score.parts[partIndex];
  if (!part) return reject("retune", { code: "unknown-part" });
  const ordered = [...part.instrument.strings].sort((a, b) => a.displayOrder - b.displayOrder);
  const index = ordered.findIndex((string) => string.id === stringId);
  if (index < 0) return reject("retune", { code: "unknown-string" });
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= ordered.length) {
    return succeed("retune", "弦的顺序没有变化。", score, false, false);
  }
  const orderA = ordered[index].displayOrder;
  const orderB = ordered[swap].displayOrder;
  const instrument: StringInstrument = {
    ...part.instrument,
    strings: part.instrument.strings.map((string) => {
      if (string.id === ordered[index].id) return { ...string, displayOrder: orderB };
      if (string.id === ordered[swap].id) return { ...string, displayOrder: orderA };
      return string;
    }),
  };
  return succeed("retune", "调整了弦的显示顺序。音高和品位都没变。", mapPart(score, partIndex, { ...part, instrument }), false, false);
}

export function setJianpu(score: Score, partId: string, jianpu: JianpuDirective): OpResult {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  const part = score.parts[partIndex];
  if (!part) return reject("notation-directive", { code: "unknown-part" });
  return succeed(
    "notation-directive",
    "改了简谱写法。这是记谱指令，五线谱音高和 TAB 品位都不应改变。",
    mapPart(score, partIndex, { ...part, jianpu }),
    false,
    false,
  );
}

export function setMeta(score: Score, patch: { title?: string; composer?: string }): Score {
  return { ...score, title: patch.title ?? score.title, composer: patch.composer ?? score.composer };
}
