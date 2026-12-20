import assert from "node:assert/strict";
import { test } from "node:test";
import * as alphaTab from "@coderline/alphatab";
import type { Score } from "./model.ts";
import { exportAlphaTex } from "./alphatex.ts";
import { parsePitch } from "./pitch.ts";
import { rat } from "./rational.ts";

function fixture(): Score {
  return {
    title: "AlphaTex adapter test",
    composer: "GS",
    parts: [
      {
        id: "guitar",
        name: "Custom guitar",
        instrument: {
          id: "custom",
          name: "Custom six",
          temperament: { kind: "12tet" },
          strings: [
            { id: "s1", displayOrder: 0, open: parsePitch("E4"), fretCount: 22 },
            { id: "s2", displayOrder: 1, open: parsePitch("B3"), fretCount: 22 },
            { id: "s3", displayOrder: 2, open: parsePitch("G3"), fretCount: 22 },
          ],
        },
        jianpu: { policy: { kind: "movable-do-major" }, referenceOctave: 4 },
        clef: { sign: "G", line: 2 },
        measures: [
          {
            id: "m1",
            key: { fifths: 0, mode: "major" },
            time: { beats: 4, beatUnit: 4 },
            voices: [
              {
                id: "v1",
                events: [
                  {
                    kind: "notes",
                    id: "e1",
                    duration: rat(1, 4),
                    notes: [{ id: "n1", pitch: parsePitch("E4") }],
                  },
                  {
                    kind: "notes",
                    id: "e2",
                    duration: rat(1, 4),
                    notes: [{ id: "n2", pitch: parsePitch("F4") }],
                  },
                  {
                    kind: "notes",
                    id: "e3",
                    duration: rat(1, 2),
                    notes: [{ id: "n3", pitch: parsePitch("G4") }],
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

test("alphaTex projection emits score, numbered, and generic TAB staves from one score", () => {
  const result = exportAlphaTex(fixture());
  assert.ok(result.tex);
  assert.match(result.tex!, /\\staff \{ score numbered \}/);
  assert.match(result.tex!, /\\staff \{ tabs \}/);
  assert.match(result.tex!, /\\tuning \(E4 B3 G3\)/);
  assert.match(result.tex!, /0\.1/);
  assert.deepEqual(result.report.items, []);
});

test("alphaTex projection is accepted by alphaTab's actual parser", () => {
  const result = exportAlphaTex(fixture());
  assert.ok(result.tex);
  const parsed = alphaTab.importer.ScoreLoader.loadAlphaTex(result.tex!);
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].staves.length, 2);
  assert.equal(parsed.tracks[0].staves[0].showStandardNotation, true);
  assert.equal(parsed.tracks[0].staves[0].showNumbered, true);
  assert.equal(parsed.tracks[0].staves[1].showTablature, true);
});

test("alphaTex export reports unsupported rhythmic values instead of approximating", () => {
  const score = fixture();
  score.parts[0].measures[0].voices[0].events[0].duration = rat(3, 8);
  score.parts[0].measures[0].voices[0].events[1].duration = rat(1, 8);
  const result = exportAlphaTex(score);
  assert.equal(result.tex, null);
  assert.ok(result.report.items.some((item) => item.code === "alphatex-projection-unsupported"));
});

test("alphaTex export omits TAB only for non-stringed parts", () => {
  const score = fixture();
  score.parts[0].instrument.strings = [];
  const result = exportAlphaTex(score);
  assert.ok(result.tex);
  assert.match(result.tex!, /\\staff \{ score numbered \}/);
  assert.doesNotMatch(result.tex!, /\\staff \{ tabs \}/);
});

test("alphaTex adapter can render each equal notation view independently", () => {
  const score = fixture();
  const staff = exportAlphaTex(score, "staff");
  const jianpu = exportAlphaTex(score, "jianpu");
  const tab = exportAlphaTex(score, "tab");
  assert.ok(staff.tex);
  assert.ok(jianpu.tex);
  assert.ok(tab.tex);
  assert.ok(staff.tex!.includes("\\staff { score }"));
  assert.ok(jianpu.tex!.includes("\\staff { numbered }"));
  assert.ok(tab.tex!.includes("\\staff { tabs }"));
  assert.equal(staff.tex!.includes("\\staff { tabs }"), false);
  assert.equal(jianpu.tex!.includes("\\staff { tabs }"), false);
  assert.equal(tab.tex!.includes("\\staff { score numbered }"), false);
});
