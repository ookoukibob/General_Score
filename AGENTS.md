# General Score — Project Instructions

## Product and scope

General Score is an interactive, notation-first music editor and an open music
representation project. Its canonical score model is the source of truth;
jianpu, staff notation, and tablature are projections of the same musical
content. Desktop is the long-term priority, while the core model and adapters
must remain usable independently of a specific UI runtime.

## Canonical-model invariants

- Keep sounding pitch, written spelling, rhythmic value, and performance
  position as distinct concepts.
- Preserve enharmonic spelling. MIDI/semitone values are derived comparison
  values, not the only stored pitch representation.
- Represent durations exactly with normalized rational values; do not use
  floating-point beat positions as authoritative data.
- Notation choices (clef, key signature, jianpu policy, octave reference,
  spelling, layout) must not silently change sounding pitch.
- TAB v1 uses 12-TET semitone frets: fret 0 is the open string and each fret
  raises pitch by one semitone. Every string has a stable ID, display order,
  open spelled pitch, and independent non-negative integer fret count.
- String count and tuning are data, not instrument-specific branches. Do not
  hard-code six-string guitar or four-string bass assumptions.
- Manual fingering locks are authored user intent. Re-solving automatic
  fingerings must not overwrite a still-valid manual lock. Operations that
  invalidate a lock must explain why in their result/report.
- A TAB position-only edit must preserve sounding pitch. An operation that
  changes the sounding pitch must be explicit and update the canonical note,
  so every notation view stays consistent.

## Import/export

- Format adapters must report degraded or dropped information explicitly.
  Never silently flatten unsupported multiple voices/staves, grace notes,
  tuplets, ties, lyrics, or other semantics into a misleading score.
- Do not claim broad MusicXML, MIDI, or Guitar Pro support until behavior is
  covered by fixtures from real-world files and round-trip tests.
- Keep external parsers/renderers behind adapters. The canonical model must
  not depend on alphaTab or on a particular renderer's internal types.
- A successful parse is not proof of semantic fidelity. Test imported and
  exported musical meaning (pitch spelling, duration, part/measure/voice
  structure, tuning, and manual fingering), not only string equality.

## Engineering workflow

- Read this file and the nearest module tests before changing core behavior.
- Work on focused feature branches; do not push directly to `main` and do not
  merge PRs without the owner's explicit approval.
- Every core operation needs success, rejection, and invariant tests where
  applicable. Prefer immutable transformations and deterministic results.
- Keep tests for `src/gs` in the normal `npm test` command.
- Do not add auth, accounts, server persistence, or cloud collaboration unless
  explicitly requested. A local-first editor is the default.
- Keep UI, file adapters, rendering, and canonical music logic in separate
  modules. Avoid expanding the app-builder template into a platform dependency
  of the music core.
- Document assumptions and unsupported cases. An honest limited implementation
  is preferable to a broad but musically incorrect one.
