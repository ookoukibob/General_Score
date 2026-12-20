# General Score Architecture — Current Baseline

## Product thesis

General Score is an interactive score editor and an open music representation. The canonical score is the source of truth; staff notation, jianpu, and TAB are projections. A change to sounding pitch updates the canonical event, while a notation-only choice must not change sound.

## Current module boundaries

| Module | Responsibility |
|---|---|
| `model.ts` | Canonical score, part, measure, voice, event, instrument, and fingering types |
| `pitch.ts` | Spelled pitch, sounding MIDI conversion, enharmonic spelling |
| `rational.ts` | Exact whole-note rational arithmetic |
| `instrument.ts` | Example guitar, bass, and re-entrant ukulele configurations |
| `tab.ts` | 12-TET string/fret mapping, candidate positions, chord assignment |
| `jianpu.ts` | Jianpu tonic, degree, accidental, and octave projection |
| `staff.ts` | Clef-relative staff steps and key-signature accidentals |
| `operations.ts` | Immutable pitch, fingering, instrument, string, and notation operations |
| `editing.ts` | Immutable v1 event editing: rest filling, notehead deletion, chord tones, duration changes, event splitting |
| `validate.ts` | Canonical score invariants and cross-reference validation |
| `musicxml.ts` | Explicitly limited MusicXML import/export adapter |
| `alphatex.ts` | alphaTab display projection for staff, numbered notation, and TAB |
| `format.ts` | Strict versioned General Score JSON document codec |
| `history.ts` | Bounded UI-independent undo/redo plus success-only operation dispatch |
| `projections.ts` | Read-only staff, jianpu, and TAB projections from the same canonical events |
| `src/components/alphatab-view.tsx` | Browser-only alphaTab lifecycle, rendering, and playback controls |
| `src/routes/index.tsx` | First editor workspace: document IO, views, note inspector, and string configuration |

`src/gs/index.ts` is the public music-core entry point. No renderer types should enter this layer.

## Musical invariants

1. Sounding pitch and written spelling are distinct.
2. Durations remain exact rational values.
3. TAB v1 is 12-TET: each fret is one semitone; each string has independent tuning, display order, and fret count.
4. String order is independent of open-pitch order, allowing re-entrant tunings.
5. A manual fingering lock is user-authored intent. The automatic solver may flag an invalid lock, but must not silently move it. Explicit instrument edits may invalidate affected locks and then solve replacements.
6. A position-only edit preserves pitch. A pitch-changing operation is explicit and affects every notation projection.
7. Unsupported interchange semantics are reported or rejected, never silently flattened.

## Current interchange boundary

The current MusicXML adapter accepts `score-partwise` with one sequential voice and one staff per part. It rejects `backup`/`forward`, multiple voices/staves, grace notes, unpitched notes, invalid durations, unsupported time/key/clef structures, and mid-score tuning changes that this IR cannot represent. It preserves string/fret assignments only when they resolve to a configured string and reproduce the note's sounding pitch.

MusicXML is not yet a complete interchange implementation. MXL ZIP containers, MIDI, Guitar Pro, MusicXML ties/tuplets/lyrics/dynamics/tempo, and multi-staff layouts remain future adapters or model work. The importer now has a real Finale 27 regression fixture for the public-domain *Echigo-Jishi* transcription; tests verify its 47-measure sequential event semantics, explicit lyric/direction loss reporting, and semantic export/import round trip.

## UI and renderer boundary

alphaTab is integrated as a renderer through the official Vite plugin and `AlphaTabView`. `alphatex.ts` serializes the canonical model into a display-only alphaTex projection; score + numbered notation use canonical pitches, and TAB uses resolved string/fret assignments. The editor can switch among the combined view and each notation individually. The canonical model remains independent and testable without a browser or renderer. The alphaTex projection currently rejects durations outside the supported binary note-value set and reports unsupported cases instead of rounding.

## Desktop direction

The long-term product target is desktop-first with future Web reuse. The current repository is a Grok-exported React/TanStack/Vite web scaffold; Tauri packaging and a native application shell have not been implemented. Avoid adding platform-specific assumptions to `src/gs`.

## Current UI boundary

The first browser workspace supports opening/exporting GS v1 JSON, selecting parts, switching staff/Jianpu/TAB projections, playback through alphaTab, changing note pitch by semitone, selecting alternate TAB positions, editing each string tuning/fret count, adding/removing/reordering strings, and bounded undo/redo. Basic v1 event editing can fill a selected rest, delete a notehead (turning the last notehead into a rest), add a chord tone, change a note duration by consuming or creating adjacent rests, and split a renderable event into equal-duration attacks. This remains an early single-voice authoring surface, not a complete engraving editor: free-position insertion, arbitrary onset movement, general voice/staff editing, ties/tuplets, grace notes, page layout controls, keyboard note entry, and rich selection tools are not implemented.

## Next milestones

1. [x] Run the core CI gates and resolve failures.
2. [x] Add an external Finale 27 MusicXML fixture and semantic round-trip assertions.
3. [ ] Design the event timeline needed for multiple voices, ties, tuplets, grace notes, and tempo/dynamics.
4. Build an alphaTab adapter spike and verify the three notation projections against the canonical score.
5. Implement the synchronized editor and command-based UI over the core operations/history.
6. Add MXL, MIDI, and Guitar Pro adapters with explicit loss reports.
7. Evaluate desktop packaging after the Web editor architecture is stable.
