import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Score } from "./model.ts";
import { exportMusicXml, importMusicXml, parseXml, soundingMidis } from "./musicxml.ts";
import { formatPitch, parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";
import { validateScore } from "./validate.ts";

function fixture(): Score {
  return {
    title: 'A & <B> "C"',
    composer: "O'Brien & Friends",
    parts: [
      {
        id: "part-1",
        name: "Guitar & Bass",
        instrument: {
          id: "instrument-1",
          name: "Custom 6-string",
          temperament: { kind: "12tet" },
          strings: [
            { id: "s1", displayOrder: 0, open: parsePitch("E4"), fretCount: 22 },
            { id: "s2", displayOrder: 1, open: parsePitch("B3"), fretCount: 22 },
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
                        pitch: parsePitch("C#4"),
                        fingering: { stringId: "s2", fret: 2, lock: "position" },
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

test("MusicXML export escapes metadata and import restores it", () => {
  const exported = exportMusicXml(fixture());
  assert.ok(exported.xml);
  assert.ok(exported.xml?.includes("A &amp; &lt;B&gt; &quot;C&quot;"));
  assert.ok(exported.xml?.includes("O&apos;Brien &amp; Friends"));
  const imported = importMusicXml(exported.xml!);
  assert.ok(imported.score);
  assert.equal(imported.score?.title, fixture().title);
  assert.equal(imported.score?.composer, fixture().composer);
  assert.deepEqual(soundingMidis(imported.score!), soundingMidis(fixture()));
  const importedPart = imported.score!.parts[0];
  const stringsByDisplayOrder = [...importedPart.instrument.strings].sort((a, b) => a.displayOrder - b.displayOrder);
  assert.deepEqual(stringsByDisplayOrder.map((string) => string.open), [
    parsePitch("E4"),
    parsePitch("B3"),
  ]);
  const importedEvent = importedPart.measures[0].voices[0].events[0];
  if (importedEvent.kind !== "notes") throw new Error("expected note event");
  assert.deepEqual(importedEvent.notes[0].fingering, {
    stringId: "line1",
    fret: 2,
    lock: "position",
  });
  assert.deepEqual(imported.report.items.filter((item) => item.severity === "dropped"), []);
});

test("XML parser handles an external DOCTYPE, namespaces, CDATA, and standard entities", () => {
  const xml = [
    '<!DOCTYPE music:score-partwise PUBLIC "-//Example//DTD MusicXML 4.0//EN" "score.dtd">',
    "<music:score-partwise><music:work>",
    "<music:work-title><![CDATA[A < B]]> &amp; C</music:work-title>",
    "</music:work></music:score-partwise>",
  ].join("");
  const root = parseXml(xml);
  assert.equal(root.name, "music:score-partwise");
  assert.equal(root.children[0].children[0].text, "A < B & C");
});

test("multi-voice MusicXML is rejected instead of silently flattened", () => {
  const xml = [
    '<?xml version="1.0"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "partwise.dtd">',
    "<score-partwise>",
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>',
    '<part id="P1"><measure number="1">',
    "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>",
    "<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice></note>",
    "<backup><duration>1</duration></backup>",
    "<note><pitch><step>E</step><octave>3</octave></pitch><duration>1</duration><voice>2</voice></note>",
    "</measure></part></score-partwise>",
  ].join("");
  const imported = importMusicXml(xml);
  assert.equal(imported.score, null);
  assert.ok(imported.report.items.some((item) => item.code === "polyphonic-import-unsupported"));
});

test("zero-duration notes are rejected", () => {
  const xml = [
    "<score-partwise>",
    '<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>',
    '<part id="P1"><measure number="1">',
    "<attributes><divisions>1</divisions></attributes>",
    "<note><pitch><step>C</step><octave>4</octave></pitch><duration>0</duration></note>",
    "</measure></part></score-partwise>",
  ].join("");
  const imported = importMusicXml(xml);
  assert.equal(imported.score, null);
  assert.ok(imported.report.items.some((item) => item.code === "invalid-or-missing-duration"));
});

test("MusicXML import rejects TAB positions that do not sound the written pitch", () => {
  const exported = exportMusicXml(fixture());
  assert.ok(exported.xml);
  const invalid = exported.xml!.replace("<fret>2</fret>", "<fret>3</fret>");
  const imported = importMusicXml(invalid);
  assert.ok(imported.score);
  assert.equal(imported.score?.parts[0].measures[0].voices[0].events[0].kind, "notes");
  const event = imported.score!.parts[0].measures[0].voices[0].events[0];
  if (event.kind !== "notes") throw new Error("expected note event");
  assert.equal(event.notes[0].fingering, undefined);
  assert.ok(imported.report.items.some((item) => item.code === "technical-unmapped"));
});

test("MusicXML parser rejects malformed nesting and unknown entities", () => {
  assert.throws(() => parseXml("<score-partwise><part></score-partwise>"));
  assert.throws(() => parseXml("<score-partwise><work-title>&custom;</work-title></score-partwise>"));
});
test("MusicXML TAB clefs preserve pitch data with an explicit staff-clef assumption", () => {
  const exported = exportMusicXml(fixture());
  assert.ok(exported.xml);
  const tabXml = exported.xml!.replace("<sign>G</sign>", "<sign>TAB</sign>");
  const imported = importMusicXml(tabXml);
  assert.ok(imported.score);
  assert.deepEqual(imported.score?.parts[0].clef, { sign: "G", line: 2 });
  assert.ok(imported.report.items.some((item) => item.code === "non-pitched-clef-mapped"));
  assert.deepEqual(soundingMidis(imported.score!), soundingMidis(fixture()));
});

test("MusicXML export refuses an invalid canonical measure instead of writing partial XML", () => {
  const invalid = fixture();
  invalid.parts[0].measures[0].voices[0].events[0].duration = rat(1, 2);
  const exported = exportMusicXml(invalid);
  assert.equal(exported.xml, null);
  assert.ok(exported.report.items.some((item) => item.code === "invalid-canonical-score"));
});

test("XML parser ignores comments around the external DOCTYPE and rejects illegal XML characters", () => {
  const root = parseXml("<!-- note: <!DOCTYPE is text here -->" + "<!DOCTYPE score-partwise SYSTEM \"score.dtd\">" + "<score-partwise/>");
  assert.equal(root.name, "score-partwise");
  assert.throws(() => parseXml("<score-partwise>&#1;</score-partwise>"));
});


function musicalSnapshot(score: Score) {
  return {
    title: score.title,
    composer: score.composer,
    parts: score.parts.map((part) => ({
      name: part.name,
      clef: part.clef,
      instrument: {
        temperament: part.instrument.temperament,
        strings: [...part.instrument.strings]
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((string) => ({
            displayOrder: string.displayOrder,
            open: formatPitch(string.open),
            fretCount: string.fretCount,
          })),
      },
      measures: part.measures.map((measure) => ({
        key: measure.key,
        time: measure.time,
        voices: measure.voices.map((voice) =>
          voice.events.map((event) =>
            event.kind === "rest"
              ? { kind: "rest", duration: event.duration }
              : {
                  kind: "notes",
                  duration: event.duration,
                  notes: event.notes.map((note) => ({
                    pitch: formatPitch(note.pitch),
                    fingering: note.fingering
                      ? { stringId: note.fingering.stringId, fret: note.fingering.fret, lock: note.fingering.lock }
                      : null,
                  })),
                },
          ),
        ),
      })),
    })),
  };
}

test("real-world Echigo-Jishi MusicXML fixture preserves sequential musical semantics through a round trip", async () => {
  const xml = await readFile(new URL("./fixtures/Echigo-Jishi.musicxml", import.meta.url), "utf8");
  const imported = importMusicXml(xml);
  assert.ok(imported.score, imported.report.items.map((item) => item.detail).join("\n"));

  const score = imported.score;
  assert.equal(score.title, "越後獅子");
  assert.equal(score.composer, "");
  assert.equal(score.parts.length, 1);

  const part = score.parts[0];
  assert.ok(part);
  assert.equal(part.measures.length, 47);
  assert.ok(part.measures.every((measure) => measure.voices.length === 1));
  assert.ok(part.measures.every((measure) => measure.time.beats === 2 && measure.time.beatUnit === 4));

  const events = part.measures.flatMap((measure) => measure.voices[0].events);
  assert.equal(events.length, 169);
  assert.equal(events.filter((event) => event.kind === "rest").length, 6);
  assert.equal(
    events.filter((event) => event.kind === "notes").reduce((count, event) => count + event.notes.length, 0),
    163,
  );
  assert.deepEqual(
    events.filter((event) => event.kind === "notes").slice(0, 8).map((event) => {
      if (event.kind !== "notes") throw new Error("expected note event");
      return formatPitch(event.notes[0].pitch);
    }),
    ["A4", "A4", "B4", "A4", "B4", "A4", "B4", "C5"],
  );
  assert.deepEqual(events[0].duration, rat(1, 8));
  assert.deepEqual(validateScore(score), []);

  // This external Finale export contains engraving/layout and lyric metadata
  // which v1 does not represent. The importer must disclose those losses.
  assert.ok(imported.report.items.some((item) => item.code === "measure-element-direction"));
  assert.ok(imported.report.items.some((item) => item.code === "element-lyric"));

  const exported = exportMusicXml(score);
  assert.ok(exported.xml, exported.report.items.map((item) => item.detail).join("\n"));
  const roundTripped = importMusicXml(exported.xml);
  assert.ok(roundTripped.score, roundTripped.report.items.map((item) => item.detail).join("\n"));
  assert.deepEqual(musicalSnapshot(roundTripped.score), musicalSnapshot(score));
});
