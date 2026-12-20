import { z } from "zod";
import type { Score } from "./model.ts";
import { validateScore } from "./validate.ts";

export const GS_FORMAT_NAME = "general-score" as const;
export const GS_FORMAT_VERSION = 1 as const;

const SafeInteger = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

const RationalSchema = z.object({
  num: SafeInteger.refine((value) => value > 0, { message: "Duration numerator must be positive" }),
  den: SafeInteger.refine((value) => value > 0, { message: "Duration denominator must be positive" }),
}).strict().refine(({ num, den }) => {
  let a = num;
  let b = den;
  while (b !== 0) [a, b] = [b, a % b];
  return a === 1;
}, { message: "Rational values must be reduced to lowest terms" });

const SpelledPitchSchema = z.object({
  step: SafeInteger.min(0).max(6),
  alter: SafeInteger.min(-2).max(2),
  octave: SafeInteger,
}).strict();

const FingeringSchema = z.object({
  stringId: z.string().min(1),
  fret: SafeInteger.min(0),
  lock: z.enum(["auto", "position"]),
}).strict();

const NoteheadSchema = z.object({
  id: z.string().min(1),
  pitch: SpelledPitchSchema,
  fingering: FingeringSchema.optional(),
}).strict();

const EventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("rest"),
    id: z.string().min(1),
    duration: RationalSchema,
  }).strict(),
  z.object({
    kind: z.literal("notes"),
    id: z.string().min(1),
    duration: RationalSchema,
    notes: z.array(NoteheadSchema).min(1),
  }).strict(),
]);

const JianpuPolicySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("movable-do-major") }).strict(),
  z.object({ kind: z.literal("movable-do-tonic") }).strict(),
  z.object({ kind: z.literal("fixed-do"), tonic: SpelledPitchSchema }).strict(),
]);

const StringInstrumentSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  temperament: z.object({ kind: z.literal("12tet") }).strict(),
  strings: z.array(z.object({
    id: z.string().min(1),
    displayOrder: SafeInteger.min(0),
    open: SpelledPitchSchema,
    fretCount: SafeInteger.min(0),
  }).strict()),
}).strict().superRefine((instrument, context) => {
  const ids = new Set<string>();
  const orders = new Set<number>();
  instrument.strings.forEach((string, index) => {
    if (ids.has(string.id)) context.addIssue({ code: "custom", path: ["strings", index, "id"], message: "Duplicate string ID" });
    if (orders.has(string.displayOrder)) context.addIssue({ code: "custom", path: ["strings", index, "displayOrder"], message: "Duplicate string display order" });
    ids.add(string.id);
    orders.add(string.displayOrder);
  });
});

const ScoreSchema = z.object({
  title: z.string(),
  composer: z.string(),
  parts: z.array(z.object({
    id: z.string().min(1),
    name: z.string(),
    instrument: StringInstrumentSchema,
    jianpu: z.object({
      policy: JianpuPolicySchema,
      referenceOctave: SafeInteger,
    }).strict(),
    clef: z.object({ sign: z.enum(["G", "F", "C"]), line: SafeInteger.min(1).max(5) }).strict(),
    measures: z.array(z.object({
      id: z.string().min(1),
      key: z.object({
        fifths: SafeInteger.min(-7).max(7),
        mode: z.enum(["major", "minor"]),
      }).strict(),
      time: z.object({
        beats: SafeInteger.min(1),
        beatUnit: SafeInteger.min(1),
      }).strict(),
      voices: z.array(z.object({
        id: z.string().min(1),
        events: z.array(EventSchema),
      }).strict()).min(1),
    }).strict()),
  }).strict()),
}).strict();

const DocumentEnvelopeSchema = z.object({
  format: z.literal(GS_FORMAT_NAME),
  version: z.literal(GS_FORMAT_VERSION),
  score: ScoreSchema,
}).strict();

export type GsDocumentErrorCode =
  | "invalid-json"
  | "invalid-envelope"
  | "unsupported-format"
  | "unsupported-version"
  | "invalid-score";

export type GsDocumentParseResult =
  | { ok: true; score: Score; format: typeof GS_FORMAT_NAME; version: typeof GS_FORMAT_VERSION }
  | { ok: false; code: GsDocumentErrorCode; message: string; details?: unknown };

/**
 * Parse a General Score v1 JSON document. This is a JSON document codec, not
 * yet a ZIP bundle/container; extension and asset packaging remain separate
 * product-format decisions.
 */
export function parseGsJson(source: string): GsDocumentParseResult {
  let value: unknown;
  try {
    value = JSON.parse(source) as unknown;
  } catch (error) {
    return {
      ok: false,
      code: "invalid-json",
      message: error instanceof Error ? error.message : "Invalid JSON",
    };
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: "invalid-envelope", message: "Document root must be an object." };
  }
  const record = value as Record<string, unknown>;
  if (record.format !== GS_FORMAT_NAME) {
    return { ok: false, code: "unsupported-format", message: "Not a General Score document." };
  }
  if (record.version !== GS_FORMAT_VERSION) {
    return { ok: false, code: "unsupported-version", message: `Unsupported General Score version: ${String(record.version)}` };
  }

  const parsed = DocumentEnvelopeSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, code: "invalid-envelope", message: "Document does not match the General Score v1 schema.", details: parsed.error.issues };
  }

  const score = parsed.data.score as Score;
  const issues = validateScore(score);
  if (issues.length > 0) {
    return { ok: false, code: "invalid-score", message: "Document contains an invalid canonical score.", details: issues };
  }
  return { ok: true, score, format: GS_FORMAT_NAME, version: GS_FORMAT_VERSION };
}

/** Serialize a validated score as stable, human-readable General Score v1 JSON. */
export function serializeGsJson(score: Score): string {
  const parsed = ScoreSchema.safeParse(score);
  if (!parsed.success) {
    throw new Error(`Score does not match the General Score schema: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  }
  const issues = validateScore(parsed.data as Score);
  if (issues.length > 0) {
    throw new Error(`Score invariants failed: ${issues.map((issue) => `${issue.path} ${issue.code} ${issue.detail}`).join("; ")}`);
  }
  return JSON.stringify({
    format: GS_FORMAT_NAME,
    version: GS_FORMAT_VERSION,
    score: parsed.data,
  }, null, 2);
}
