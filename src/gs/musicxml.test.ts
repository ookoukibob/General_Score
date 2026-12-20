import assert from "node:assert/strict";
import { test } from "node:test";
import type { Score } from "./model.ts";
import { exportMusicXml, importMusicXml, parseXml, soundingMidis } from "./musicxml.ts";
import { parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";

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
