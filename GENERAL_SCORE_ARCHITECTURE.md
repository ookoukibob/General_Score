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
| `editing.ts` | Immutable v1 event editing plus part/voice structure operations |
| `navigation.ts` | Chronological cursor positions within one v1 part/voice stream |
| `keyboard.ts` | Keyboard note-entry duration and pitch-key mapping |
| `validate.ts` | Canonical score invariants and cross-reference validation |
| `musicxml.ts` | Explicitly limited MusicXML import/export adapter |
| `alphatex.ts` | alphaTab display projection for staff, numbered notation, and TAB |
| `format.ts` | Strict versioned General Score JSON document codec |
| `history.ts` | Bounded UI-independent undo/redo plus success-only operation dispatch |
| `projections.ts` | Read-only staff, jianpu, and TAB projections from the same canonical events |
| `src/components/alphatab-view.tsx` | Browser-only alphaTab lifecycle, rendering, and playback controls |
| `src/routes/index.tsx` | First editor workspace: document IO, part/voice management, notation views, note inspector, and string configuration |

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

The current MusicXML adapter accepts `score-partwise` with one sequential voice and one staff per part. This is an importer limitation, not a general v1 model limitation: the v1 model and alphaTex projection can now represent multiple independent sequential voices per part. The importer still rejects `backup`/`forward`, multiple voices/staves, grace notes, unpitched notes, invalid durations, unsupported time/key/clef structures, and mid-score tuning changes that this IR cannot represent. It preserves string/fret assignments only when they resolve to a configured string and reproduce the note's sounding pitch.

MusicXML is not yet a complete interchange implementation. MXL ZIP containers, MIDI, Guitar Pro, MusicXML ties/tuplets/lyrics/dynamics/tempo, and multi-staff layouts remain future adapters or model work. The importer now has a real Finale 27 regression fixture for the public-domain *Echigo-Jishi* transcription; tests verify its 47-measure sequential event semantics, explicit lyric/direction loss reporting, and semantic export/import round trip.

## UI and renderer boundary

alphaTab is integrated as a renderer through the official Vite plugin and `AlphaTabView`. `alphatex.ts` serializes the canonical model into a display-only alphaTex projection; score + numbered notation use canonical pitches, and TAB uses resolved string/fret assignments. The editor can switch among the combined view and each notation individually. The canonical model remains independent and testable without a browser or renderer. The alphaTex projection currently rejects durations outside the supported binary note-value set and reports unsupported cases instead of rounding.

## Desktop direction

The long-term product target is desktop-first with future Web reuse. The current repository is a Grok-exported React/TanStack/Vite web scaffold; Tauri packaging and a native application shell have not been implemented. Avoid adding platform-specific assumptions to `src/gs`.

## Current UI boundary

The first browser workspace supports opening/exporting GS v1 JSON, selecting/adding/removing/renaming parts, switching staff/Jianpu/TAB projections, playback through alphaTab, changing note pitch by semitone, selecting alternate TAB positions, editing each string tuning/fret count, adding/removing/reordering strings, and bounded undo/redo. Basic event editing can fill all or part of a selected rest, delete a notehead (turning the last notehead into a rest), add a chord tone, change a note duration by consuming or creating adjacent rests, and split a renderable event into equal-duration attacks. A part can have multiple independent voices; the UI exposes one voice at a time and can add or remove a voice across all measures. New parts and voices start as full-measure rests; the empty workspace can create its first guitar, bass, or ukulele part without loading a demo score. In v1, voice identity across measures is positional by array index because the data format does not define persistent voice IDs; validation requires a consistent voice count in all measures, and each voice must fill its measure exactly. The keyboard editor provides an explicit note-input mode (N to toggle, A–G to enter/repitch, Shift+A–G for chord tones, 1–7 for binary durations, accidentals, arrow-key pitch changes, and chronological left/right navigation). Keyboard insertion still fills existing rests only. Part templates currently use fretted-string instruments. This remains an early editor, not a complete engraving editor: free-position insertion, arbitrary onset movement, explicit staff identity, ties/tuplets, grace notes, page layout controls, and rich score-surface selection are not implemented.

## Next milestones

1. [x] Run the core CI gates and resolve failures.
2. [x] Add an external Finale 27 MusicXML fixture and semantic round-trip assertions.
3. [ ] Design the v2 event timeline and stable Staff/Voice identities needed for same-voice overlaps, intentional gaps/pickups, ties, tuplets, grace notes, and tempo/dynamics.
4. Build an alphaTab adapter spike and verify the three notation projections against the canonical score.
5. [x] Implement the first keyboard note-input mode and chronological per-voice cursor navigation.
6. Implement the synchronized editor and command-based UI over the core operations/history.
6. Add MXL, MIDI, and Guitar Pro adapters with explicit loss reports.
8. Evaluate desktop packaging after the Web editor architecture is stable.

## v1 part and voice operations

v1 can add, remove, and rename a `Part`. A new part copies the selected reference part's measure key/meter map and starts with one voice containing a full-measure rest in every measure. The current instrument model is a `StringInstrument`, so built-in part presets are guitar, bass, and re-entrant ukulele; this does not yet represent piano, winds, percussion, or multi-staff instruments.

v1 can add/remove a voice at a given array index across every measure in a part. New voices begin as one full-measure rest per bar. Voice count must remain constant across a part's measures, and every voice must fill each measure exactly. Because voice records are nested inside measures and do not carry a persistent cross-measure identity, the same array index is the correspondence mechanism. This is a deliberately bounded v1 editing capability, not the final staff/voice identity model proposed in `GENERAL_SCORE_TIMELINE_RFC.md`.

## Open-source design references

- [Escala](https://github.com/gallegretti/escala) (MIT): reference for separating selection state from editor actions and for batching undoable operations.
- [VexFlow](https://github.com/vexflow/vexflow) (MIT): reference for the distinction between a staff and its independent voices, and for organizing multiple voices on one staff.
- [MuseScore Studio Handbook](https://handbook.musescore.org/basics/default-keyboard-shortcuts): reference for familiar keyboard note-entry conventions (A–G, numeric durations, accidentals, and cursor/pitch keys); no MuseScore code is copied.

No code from these projects is vendored by this milestone, and neither project becomes the canonical score model. The alphaTab renderer remains a projection over General Score's own model. Third-party package licenses remain independent of the repository's MIT license.