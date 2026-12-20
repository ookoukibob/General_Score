import type { Part, Score, Voice } from "./model.ts";
import { formatPitch } from "./pitch.ts";
import { loss, type LossReport } from "./loss.ts";
import { resolveAutoFingerings } from "./operations.ts";
import { stringsInDisplayOrder, tabStringNumber } from "./tab.ts";
import { validateScore } from "./validate.ts";

export type AlphaTexView = "all" | "staff" | "jianpu" | "tab";
export type AlphaTexExportResult = { tex: string | null; report: LossReport };

const MAJOR_KEYS = [
  "Cb", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C",
  "G", "D", "A", "E", "B", "F#", "C#",
] as const;

function keyName(fifths: number, mode: "major" | "minor"): string {
  const major = MAJOR_KEYS[fifths + 7];
  if (!major) throw new Error("Unsupported key signature fifths=" + fifths);
  if (mode === "major") return major;
  const minorNames = [
    "Abm", "Ebm", "Bbm", "Fm", "Cm", "Gm", "Dm", "Am",
    "Em", "Bm", "F#m", "C#m", "G#m", "D#m", "A#m",
  ] as const;
  return minorNames[fifths + 7];
}

function durationToken(num: number, den: number): string | null {
  if (num !== 1 || ![1, 2, 4, 8, 16, 32, 64, 128].includes(den)) return null;
  return ":" + den;
}

function escapeAlphaTexString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, "\\n");
}

function voiceEvents(voice: Voice, part: Part, staffKind: "pitched" | "tab"): string[] {
  const tokens: string[] = [];
  for (const event of voice.events) {
    const duration = durationToken(event.duration.num, event.duration.den);
    if (!duration) {
      throw new Error(
        "Event " + event.id + " has a duration not yet expressible in alphaTex v1 (" +
        event.duration.num + "/" + event.duration.den + ").",
      );
    }
    if (event.kind === "rest") {
      tokens.push(duration + " r");
      continue;
    }
    if (staffKind === "pitched") {
      const notes = event.notes.map((note) => formatPitch(note.pitch));
      tokens.push(duration + " " + (notes.length === 1 ? notes[0] : "(" + notes.join(" ") + ")"));
      continue;
    }
    const notes = event.notes.map((note) => {
      const fingering = note.fingering;
      if (!fingering) throw new Error("Note " + note.id + " has no resolved TAB position.");
      return fingering.fret + "." + tabStringNumber(part.instrument, fingering.stringId);
    });
    tokens.push(duration + " " + (notes.length === 1 ? notes[0] : "(" + notes.join(" ") + ")"));
  }
  return tokens;
}

function staffBlock(part: Part, staffKind: "pitched" | "tab", view: AlphaTexView): string {
  const tabStrings = stringsInDisplayOrder(part.instrument);
  const pitchedType = view === "staff" ? "score" : view === "jianpu" ? "numbered" : "score numbered";
  const staffHeader = staffKind === "pitched"
    ? "\\staff { " + pitchedType + " }\\clef " + part.clef.sign + part.clef.line
    : "\\staff { tabs }\\tuning (" + tabStrings.map((string) => formatPitch(string.open)).join(" ") + ")";
  const voices = part.measures[0]?.voices ?? [];
  const renderedVoices = voices.map((_, voiceIndex) => {
    const bars = part.measures.map((measure) => {
      const voice = measure.voices[voiceIndex];
      if (!voice) throw new Error("Voice " + voiceIndex + " is missing from measure " + measure.id + ".");
      const metadata =
        "\\ts (" + measure.time.beats + " " + measure.time.beatUnit + ")" +
        "\\ks " + keyName(measure.key.fifths, measure.key.mode);
      return metadata + " " + voiceEvents(voice, part, staffKind).join(" ");
    });
    return "\\voice " + bars.join(" | ") + " |";
  });
  return [staffHeader, ...renderedVoices].join("\n");
}

/**
 * Export a bounded alphaTex rendering projection.
 * Pitched events drive score + numbered notation; string/fret assignments
 * drive a second TAB staff. All three are regenerated from one canonical Part.
 */
export function exportAlphaTex(score: Score, view: AlphaTexView = "all"): AlphaTexExportResult {
  const report = loss("alphaTex", "export");
  const issues = validateScore(score);
  if (issues.length > 0) {
    report.items.push({
      severity: "dropped",
      code: "invalid-canonical-score",
      detail: issues.map((issue) => issue.path + " " + issue.code + ": " + issue.detail).join("; "),
    });
    return { tex: null, report };
  }

  const resolved = resolveAutoFingerings(score);
  const tracks: string[] = [];
  try {
    for (const part of resolved.parts) {
      const expectedVoiceCount = part.measures[0]?.voices.length ?? 0;
      if (part.measures.some((measure) => measure.voices.length !== expectedVoiceCount)) {
        throw new Error("Part " + part.id + " changes its voice count between measures.");
      }
      const hasTabs = part.instrument.strings.length > 0;
      const showPitched = view !== "tab";
      const showTab = (view === "all" || view === "tab") && hasTabs;
      const pitched = showPitched ? staffBlock(part, "pitched", view) : null;
      const tab = showTab ? staffBlock(part, "tab", view) : null;
      tracks.push(
        "\\track \"" + escapeAlphaTexString(part.name) + "\"\n" +
        [pitched, tab].filter(Boolean).join("\n"),
      );
    }
    const title = "\\title \"" + escapeAlphaTexString(score.title) + "\"";
    const composer = score.composer ? "\\music \"" + escapeAlphaTexString(score.composer) + "\"" : "";
    return { tex: [title, composer, ...tracks].filter(Boolean).join("\n\n"), report };
  } catch (error) {
    report.items.push({
      severity: "dropped",
      code: "alphatex-projection-unsupported",
      detail: error instanceof Error ? error.message : String(error),
    });
    return { tex: null, report };
  }
}
