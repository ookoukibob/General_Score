# General Score Document Format — v1 Draft

Status: implemented JSON codec; package/container and file extension remain intentionally undecided.

## 1. Envelope

A v1 document is a UTF-8 JSON object with exactly these top-level members:

```json
{
  "format": "general-score",
  "version": 1,
  "score": {
    "title": "Example",
    "composer": "",
    "parts": []
  }
}
```

The `format` discriminator is `general-score`. The integer `version` identifies the document schema, not the application version. The `score` value is the canonical music model.

Version 1 is currently stored as plain JSON. The codec does not imply a `.gs` or `.gscore` extension, MIME registration, ZIP container, embedded-asset layout, or compression policy. Those remain separate compatibility decisions.

## 2. Canonical score semantics

- `Score` contains title, composer, and an ordered list of `Part` objects.
- A `Part` owns its instrument configuration, jianpu policy, staff clef, and measures.
- A `Measure` materializes key and time signatures so interpretation does not depend on hidden carry state.
- A `Voice` is an ordered sequence of events. v1 events are notes/chords or rests.
- Every part, measure, voice, event, notehead, instrument, and string has a stable string ID.

## 3. Pitch

A pitch is spelled, not stored only as MIDI:

```json
{ "step": 0, "alter": 1, "octave": 4 }
```

`step` is C=0, D=1, E=2, F=3, G=4, A=5, B=6. `alter` is an integer from -2 to +2 semitones (double-flat through double-sharp). `octave` is a safe integer using scientific pitch notation. Sounding MIDI pitch is derived. Enharmonic spellings are distinct canonical values.

## 4. Rhythm

Durations are positive, reduced rational numbers measured in whole-note units. For example, a quarter note is `1/4`, a dotted quarter is `3/8`, and a 4/4 measure has length `1`. Floating-point beat positions are not authoritative.

## 5. TAB v1

`StringInstrument.temperament.kind` is `12tet`. Every string has:

- a stable `id`;
- `displayOrder` (0 is the top displayed TAB line; order is independent of pitch);
- a spelled `open` pitch;
- an independent non-negative integer `fretCount`.

Fret 0 is the open string. Each additional fret raises sounding pitch by one semitone. The model does not assume six strings, standard guitar tuning, monotonically ordered pitches, or equal fret counts. Re-entrant tunings are valid.

A notehead's optional `fingering` refers to a string ID and fret. `lock: position` is manual user intent and must not be silently overwritten by automatic resolution. `lock: auto` may be re-solved. Moving a position without changing sound and changing the sounding pitch are distinct operations.

## 6. Jianpu and staff notation

Jianpu policy and reference octave are stored as notation directives; they do not change sounding pitch. The staff clef is a G, F, or C clef with a line number from 1 to 5. These are views of canonical notes, not independent copies of note data.

## 7. Validation and compatibility

`parseGsJson` performs strict structural validation and canonical-score semantic validation. It rejects unknown top-level or model properties, unsupported versions, unsafe integers, unnormalized durations, invalid string configurations, and invalid fingering references.

v1 has no implicit migration. A future version must add an explicit migration path with fixtures; opening an unknown future version must fail without modifying the source file. A save operation must never overwrite the original file after a failed parse or migration.

## 8. Not represented in v1

Tuplets, ties, slurs, grace notes, dynamics, tempo maps, lyrics, ornaments, instrument transposition, multiple staves per part, arbitrary event offsets, per-string capos, and non-12-TET fret spacing are not yet part of the canonical schema. Import/export adapters must report unsupported or dropped information instead of silently inventing equivalent data.

## 9. Implementation

`src/gs/format.ts` is the executable v1 schema and JSON codec. `src/gs/validate.ts` contains semantic invariants that cannot be expressed by the structural schema alone. `src/gs/format.test.ts` covers round-trip, malformed documents, and version rejection.
